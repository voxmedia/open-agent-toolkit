import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  GATE_AWARE_SKILLS,
  getFrontmatterBlock,
} from '@commands/shared/frontmatter';
import {
  getPackMemberNames,
  PACK_MANIFEST,
} from '@commands/tools/shared/pack-manifest';
import { CURSOR_MODEL_PIN_MAPPINGS } from '@providers/cursor/codec/catalog';
import { git as fixtureGit, initMainRepo, runOat } from '@test-support/run-oat';
import { expectDispatchStampFieldContract } from '@test-support/skills/dispatch-stamp-contract';
import {
  readDeclaredVersion,
  resolveDeclaredVersion,
} from '@test-support/skills/skill-version';
import { afterEach, describe, expect, it } from 'vitest';

import { validateChangedSkillVersionBumps, validateOatSkills } from './skills';

const execFileAsync = promisify(execFile);

async function createSkillFile(
  root: string,
  dirName: string,
  content: string,
): Promise<string> {
  const skillDir = join(root, '.agents', 'skills', dirName);
  await mkdir(skillDir, { recursive: true });
  const skillPath = join(skillDir, 'SKILL.md');
  await writeFile(skillPath, content, 'utf8');
  return skillPath;
}

function validSkillContent(skillName: string): string {
  return [
    '---',
    `name: ${skillName}`,
    'description: Use when validating oat skill structure. Provides a valid fixture for validator tests.',
    'disable-model-invocation: true',
    'user-invocable: true',
    'allowed-tools: Read, Write',
    // Every skill must declare a resolvable version: the structural validator
    // reports `skill-version-missing` for one that does not, so a fixture
    // without a version would add that finding to every unrelated assertion.
    'metadata:',
    '  version: 1.0.0',
    '---',
    '',
    '# Demo',
    '',
    '## Progress Indicators (User-Facing)',
    '',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    ' OAT ▸ DEMO',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  ].join('\n');
}

function validGateableSkillContent(skillName: string): string {
  return [
    '---',
    `name: ${skillName}`,
    'description: Use when validating oat skill structure. Provides a valid fixture for validator tests.',
    'disable-model-invocation: true',
    'user-invocable: true',
    'allowed-tools: Read, Write',
    'oat_gateable: true',
    'metadata:',
    '  version: 1.0.0',
    '---',
    '',
    '# Demo',
    '',
    '## Progress Indicators (User-Facing)',
    '',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    ' OAT ▸ DEMO',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  ].join('\n');
}

async function createSyncedBookkeepingInventory(
  root: string,
  entries: Array<{
    file: string;
    anchor: string;
    guard?: string;
    kind: string;
  }>,
): Promise<string> {
  const inventoryPath = join(
    root,
    'packages',
    'cli',
    'src',
    'validation',
    'synced-bookkeeping-sites.json',
  );
  await mkdir(join(inventoryPath, '..'), { recursive: true });
  await writeFile(
    inventoryPath,
    `${JSON.stringify(entries, null, 2)}\n`,
    'utf8',
  );
  return inventoryPath;
}

function currentSkillContent(
  skillName: string,
  version: string,
  body: string,
): string {
  return [
    '---',
    `name: ${skillName}`,
    `version: ${version}`,
    'description: Use when validating oat skill structure. Provides a valid fixture for validator tests.',
    'disable-model-invocation: true',
    'user-invocable: true',
    'allowed-tools: Read, Write',
    '---',
    '',
    '# Demo',
    '',
    '## Progress Indicators (User-Facing)',
    '',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    ' OAT ▸ DEMO',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    '',
    body,
  ].join('\n');
}

// The alias finding is an error since step 1 of the retirement schedule in
// `DR-260908-bundled-skills-declare`; it is no longer a non-blocking warning.
function aliasFinding(file: string, version: string) {
  return {
    file,
    code: 'skill-version-alias',
    severity: 'error',
    message: `Frontmatter version ${version} uses the deprecated top-level alias; move it to metadata.version (metadata.version wins when both are present)`,
  };
}

const implementSkillPath = '.agents/skills/oat-project-implement/SKILL.md';

function sliceFromLastGateExecutionHeading(
  content: string,
  skillName: string,
): string {
  const headings = [...content.matchAll(/^###[^\n]*Gate Execution[^\n]*$/gm)];
  const heading = headings.at(-1);
  expect(heading, `${skillName} gate execution heading`).toBeDefined();
  return content.slice(heading!.index);
}
const implementReferencePaths = [
  'dispatch-and-dry-run.md',
  'plan-and-resume.md',
  'phase-execution.md',
  'completion-and-closeout.md',
] as const;

async function readRawRepoFile(relativePath: string): Promise<string> {
  return readFile(join(process.cwd(), '..', '..', relativePath), 'utf8');
}

async function readRepoFile(relativePath: string): Promise<string> {
  const content = await readRawRepoFile(relativePath);
  if (relativePath !== implementSkillPath) {
    return content;
  }
  const successIndex = content.indexOf('## Success Criteria');
  const references = await Promise.all(
    implementReferencePaths.map((path) =>
      readRawRepoFile(
        `.agents/skills/oat-project-implement/references/${path}`,
      ),
    ),
  );
  return [
    content.slice(0, successIndex),
    ...references,
    content.slice(successIndex),
  ].join('\n\n');
}

function getFrontmatterForTest(content: string): string {
  return content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
}

const artifactHygieneContract =
  "Artifact hygiene contract: Before finishing or committing, format every file you created or edited. Use the concrete write/fix formatting command supplied by the governing plan, task, or brief. If none is usable, discover the repository's documented write/fix command from applicable `AGENTS.md`/`CLAUDE.md` instructions and relevant package manifests; do not infer or hardcode a formatter. Prefer a file-scoped invocation when supported, and avoid rewriting unrelated files. If no command is discoverable, warn once with `no format command discovered in repo instructions; skipping`, then continue.";

function extractArtifactHygieneContract(content: string): string {
  const start = content.indexOf('Artifact hygiene contract:');
  const end = content.indexOf('\n\n', start);
  return content
    .slice(start, end === -1 ? undefined : end)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fenced code blocks, in order. Contract snippets are executed one block at a
 * time, so a safety preamble only protects the block it appears in.
 */
function fencedBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  let current: string[] | null = null;
  let fenceChar = '';
  let fenceLength = 0;

  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    const marker = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (current === null) {
      if (marker) {
        fenceChar = marker[1]![0]!;
        fenceLength = marker[1]!.length;
        current = [];
      }
      continue;
    }
    // CommonMark: a closer is a line of only fence characters, of the same kind
    // and at least as long as the opener. Requiring an exact length would let a
    // longer closer merge a guarded block into an unguarded one.
    const closes =
      marker !== null &&
      marker[1]![0] === fenceChar &&
      marker[1]!.length >= fenceLength &&
      marker[2]!.trim() === '';
    if (closes) {
      blocks.push(current.join('\n'));
      current = null;
      continue;
    }
    current.push(line);
  }

  // An unterminated block still carries instructions a runtime would execute.
  if (current !== null) blocks.push(current.join('\n'));

  return blocks;
}

describe('validateOatSkills', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map(async (dir) => {
        await rm(dir, { recursive: true, force: true });
      }),
    );
    tempDirs.length = 0;
  });

  it('reports missing SKILL.md', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await mkdir(join(root, '.agents', 'skills', 'oat-missing'), {
      recursive: true,
    });

    const result = await validateOatSkills(root);
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: join(root, '.agents', 'skills', 'oat-missing', 'SKILL.md'),
        message: 'Missing SKILL.md',
      }),
    ]);
  });

  it('reports missing SKILL.md for a non-oat canonical skill directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await mkdir(join(root, '.agents', 'skills', 'custom-skill'), {
      recursive: true,
    });
    // Control: a non-oat skill that carries its marker (and the version every
    // skill must declare) raises nothing; the oat-* contract checks stay
    // limited to oat-* directories.
    await mkdir(join(root, '.agents', 'skills', 'custom-with-marker'), {
      recursive: true,
    });
    await writeFile(
      join(root, '.agents', 'skills', 'custom-with-marker', 'SKILL.md'),
      [
        '---',
        'name: custom-with-marker',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# custom',
        '',
      ].join('\n'),
      'utf8',
    );

    const result = await validateOatSkills(root);
    expect(result.validatedSkillCount).toBe(0);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: join(root, '.agents', 'skills', 'custom-skill', 'SKILL.md'),
        message: 'Missing SKILL.md',
      }),
    ]);
  });

  it('reports missing frontmatter block', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-no-frontmatter',
      '# demo\n\nbody',
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message: 'Missing frontmatter block (--- ... ---)',
      }),
    ]);
  });

  it('reports missing required frontmatter keys', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-missing-keys',
      [
        '---',
        'name: oat-missing-keys',
        'description: Use when validating missing frontmatter keys. Provides fixture content for required-key checks.',
        'disable-model-invocation: true',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message: 'Missing frontmatter key: user-invocable',
      }),
      expect.objectContaining({
        file: skillPath,
        message: 'Missing frontmatter key: allowed-tools',
      }),
    ]);
  });

  it('reports missing Progress Indicators heading', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-no-progress-heading',
      [
        '---',
        'name: oat-no-progress-heading',
        'description: Use when validating missing progress heading behavior. Provides fixture content for heading checks.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message:
          'Missing section heading: ## Progress Indicators (User-Facing)',
      }),
    ]);
  });

  it('reports missing banner snippet when heading exists', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-no-banner',
      [
        '---',
        'name: oat-no-banner',
        'description: Use when validating banner requirements. Provides fixture content for banner checks.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        'No banner here',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message:
          'Progress Indicators section missing banner snippet (separator lines + "OAT ▸ ...")',
      }),
    ]);
  });

  it('applies the oat-* structural checks only to oat-* directories', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-valid-one',
      validSkillContent('oat-valid-one'),
    );
    await createSkillFile(
      root,
      'oat-valid-two',
      validSkillContent('oat-valid-two'),
    );
    const nonOatPath = await createSkillFile(root, 'non-oat-dir', '# ignored');

    const result = await validateOatSkills(root);
    expect(result.validatedSkillCount).toBe(2);
    // None of the `oat-*` structural findings (missing keys, progress
    // indicators, name mismatch) fire for the non-`oat-*` directory. The one
    // finding it does draw comes from the version-source pass, which walks
    // every skill directory: a `SKILL.md` with no frontmatter block declares
    // no version, and used to be reported by neither validator.
    expect(result.findings).toEqual([
      {
        file: nonOatPath,
        code: 'skill-frontmatter-missing',
        severity: 'error',
        message:
          'Missing frontmatter block (--- ... ---); a changed canonical skill or agent role must declare a version',
      },
    ]);
  });

  it('rejects staging a path under the synced project tree', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-synced-stage',
      `${validSkillContent('oat-synced-stage')}\n\n\`\`\`bash\ngit add -- .oat/projects/synced/demo/state.md\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Never stage a path under \.oat\/projects\/synced\//,
      ),
    });
  });

  it('rejects jq parsing and json mode for project scope in skill references', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-scope-json',
      validSkillContent('oat-scope-json'),
    );
    const referenceDir = join(
      root,
      '.agents',
      'skills',
      'oat-scope-json',
      'references',
    );
    await mkdir(referenceDir, { recursive: true });
    const referencePath = join(referenceDir, 'unsafe.md');
    await writeFile(
      referencePath,
      [
        '```bash',
        'PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --json | jq -r .scope)',
        '```',
      ].join('\n'),
      'utf8',
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: referencePath,
      message: expect.stringMatching(
        /^Line \d+: Resolve project scope with --format value; do not parse --json or pipe into jq$/,
      ),
    });
  });

  it('accepts a project-artifact commit guarded in the same fenced block', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-project-guarded',
      `${validSkillContent('oat-project-guarded')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts" || exit 1\nelse\n  OWNED_FILES=("$PROJECT_PATH/state.md")\n  oat internal commit-paths --identity "stable-operation" --message "chore(oat): persist artifacts" -- "\${OWNED_FILES[@]}" || exit 1\nfi\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([]);
  });

  it.each([
    [
      'oat internal commit-paths --message "write" -- "$PROJECT_PATH/state.md" || exit 1',
      'stable identity',
    ],
    [
      'oat internal commit-paths --identity "stable" --message "write" || exit 1',
      'explicit owned file list',
    ],
    [
      'oat internal commit-paths --identity "stable" --message "write" -- "$PROJECT_PATH/" || exit 1',
      'concrete owned files',
    ],
    [
      'FILES=("$PROJECT_PATH/reviews/")\nOWNED_FILES=("${FILES[@]}")\noat internal commit-paths --identity "stable" --message "write" -- "${OWNED_FILES[@]}" || exit 1',
      'concrete owned files',
    ],
    [
      'oat internal commit-paths --identity "stable" --message "write" -- "$PROJECT_PATH/*.md" || exit 1',
      'concrete owned files',
    ],
    [
      'oat internal commit-paths --identity "stable" --message "write" -- "$PROJECT_PATH/state.md"',
      'nonzero exit',
    ],
    [
      'oat internal commit-paths --identity "stable" --message "write" -- .oat/projects/synced/demo/state.md || exit 1',
      'use oat project push',
    ],
  ])(
    'rejects an unsafe exact-path public writer: %s',
    async (writer, message) => {
      const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
      tempDirs.push(root);
      const skillPath = await createSkillFile(
        root,
        'oat-project-exact-writer',
        `${validSkillContent('oat-project-exact-writer')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\n${writer}\n\`\`\`\n`,
      );
      const result = await validateOatSkills(root);
      expect(result.findings).toContainEqual({
        file: skillPath,
        message: expect.stringContaining(message),
      });
    },
  );

  it('keeps helper writes behind the same-block scope guard, including multiline messages', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-unguarded-exact',
      `${validSkillContent('oat-project-unguarded-exact')}\n\n\`\`\`bash\noat internal commit-paths --identity "stable" --message "write\ncontinued" -- "$PROJECT_PATH/state.md" || exit 1\n\`\`\`\n`,
    );
    const result = await validateOatSkills(root);
    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringContaining(
        'scope --format value guard earlier in the same fenced block',
      ),
    });
  });

  it('rejects a status-blind synced push JSON receipt', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-status-blind-push',
      `${validSkillContent('oat-project-status-blind-push')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  PUSH_OUTPUT=$(oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts" --json) || exit 1\n  PUSH_SHA=$(printf '%s\\n' "$PUSH_OUTPUT" | jq -r .sha)\nfi\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Synced push JSON receipt must validate status as pushed or up-to-date and require a full SHA before use$/,
      ),
    });
  });

  it('rejects SHA extraction before synced push receipt validation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-prevalidated-sha',
      `${validSkillContent('oat-project-prevalidated-sha')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  PUSH_OUTPUT=$(oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts" --json) || exit 1\n  PUSH_SHA=$(printf '%s\\n' "$PUSH_OUTPUT" | jq -r .sha)\n  PUSH_SHA=$(parse_synced_push_receipt "$PUSH_OUTPUT") || exit 1\nfi\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Synced push JSON receipt must not extract or use \.sha before parse_synced_push_receipt validation$/,
      ),
    });
  });

  it('accepts SHA use after synced push receipt validation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-project-validated-sha',
      `${validSkillContent('oat-project-validated-sha')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  PUSH_OUTPUT=$(oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts" --json) || exit 1\n  PUSH_SHA=$(parse_synced_push_receipt "$PUSH_OUTPUT") || exit 1\n  printf '%s\\n' "$PUSH_SHA"\nfi\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([]);
  });

  it('rejects a project push without explicit nonzero handling', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-unhandled-push',
      `${validSkillContent('oat-project-unhandled-push')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts"\nfi\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Project push must handle a nonzero exit explicitly and stop bookkeeping$/,
      ),
    });
  });

  it('rejects an unguarded project-artifact commit in a lifecycle skill', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-unguarded',
      `${validSkillContent('oat-project-unguarded')}\n\n\`\`\`bash\ngit add "$PROJECT_PATH/plan.md" "$PROJECT_PATH/implementation.md"\ngit commit -m "chore(oat): record review findings"\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Project-artifact git writes require an oat project scope --format value guard earlier in the same fenced block$/,
      ),
    });
  });

  it('rejects a shared fallback that hides project-scope resolution failure', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-fallback',
      `${validSkillContent('oat-project-fallback')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value 2>/dev/null || echo shared)\n\`\`\`\n`,
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Project scope resolution must fail closed; do not fall back to shared$/,
      ),
    });
  });

  it('reports a stale synced-bookkeeping inventory anchor', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-inventory',
      validSkillContent('oat-project-inventory'),
    );
    const inventoryPath = await createSyncedBookkeepingInventory(root, [
      {
        file: '.agents/skills/oat-project-inventory/SKILL.md',
        anchor: 'oat project push "$PROJECT_PATH" --message "missing"',
        guard: 'project-scope',
        kind: 'write',
      },
    ]);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: inventoryPath,
      message: `Stale synced-bookkeeping inventory anchor in ${skillPath}: oat project push "$PROJECT_PATH" --message "missing"`,
    });
  });

  it('reports lifecycle project-artifact writers missing from the inventory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-uninventoried',
      `${validSkillContent('oat-project-uninventoried')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts"\nelse\n  git add "$PROJECT_PATH/state.md"\nfi\n\`\`\`\n`,
    );
    const inventoryPath = await createSyncedBookkeepingInventory(root, []);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: inventoryPath,
      message: `Lifecycle project-artifact writer is missing from synced-bookkeeping inventory: ${skillPath}`,
    });
  });

  it('joins continued commands when inventorying project writers', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-continued-writer',
      `${validSkillContent('oat-project-continued-writer')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\nif [[ "$PROJECT_SCOPE" == "synced" ]]; then\n  oat project push \\\n    "$PROJECT_PATH" --message "chore(oat): persist artifacts"\nfi\n\`\`\`\n`,
    );
    const inventoryPath = await createSyncedBookkeepingInventory(root, []);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: inventoryPath,
      message: `Lifecycle project-artifact writer is missing from synced-bookkeeping inventory: ${skillPath}`,
    });
  });

  it('recognizes array pathspecs as guarded project-artifact writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-array-writer',
      `${validSkillContent('oat-project-array-writer')}\n\n\`\`\`bash\nPROJECT_OUTPUT_PATHS=("$PROJECT_PATH/state.md")\ngit add -- "\${PROJECT_OUTPUT_PATHS[@]}"\n\`\`\`\n`,
    );
    await createSyncedBookkeepingInventory(root, []);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Project-artifact git writes require an oat project scope --format value guard earlier in the same fenced block$/,
      ),
    });
  });

  it('recognizes nonstandard array pathspec names as project-artifact writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-generic-array-writer',
      `${validSkillContent('oat-project-generic-array-writer')}\n\n\`\`\`bash\nARTIFACTS_TO_COMMIT=("$PROJECT_PATH/state.md")\ncommand git add -- "\${ARTIFACTS_TO_COMMIT[@]}"\n\`\`\`\n`,
    );
    await createSyncedBookkeepingInventory(root, []);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Project-artifact git writes require an oat project scope --format value guard earlier in the same fenced block$/,
      ),
    });
  });

  it('validates project push commands behind shell guards', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-compound-push',
      `${validSkillContent('oat-project-compound-push')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\n[[ "$PROJECT_SCOPE" == "synced" ]] && oat project push "$PROJECT_PATH" --message "persist"\n\`\`\`\n`,
    );
    await createSyncedBookkeepingInventory(root, []);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(
        /^Line \d+: Project push must handle a nonzero exit explicitly and stop bookkeeping$/,
      ),
    });
  });

  it.each([
    ['git add -A', 'broad git add -A is forbidden'],
    ['if command git add -A; then :; fi', 'broad git add -A is forbidden'],
    ['git add -- "$PROJECT_PATH"', 'not the project directory or a glob'],
    ['git add -- "$PROJECT_PATH/**"', 'not the project directory or a glob'],
  ])('rejects broad project staging: %s', async (writer, message) => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-broad-writer',
      `${validSkillContent('oat-project-broad-writer')}\n\n\`\`\`bash\nPROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1\n${writer}\n\`\`\`\n`,
    );
    await createSyncedBookkeepingInventory(root, []);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: expect.stringMatching(new RegExp(`^Line \\d+: .*${message}`)),
    });
  });

  it('reports an inventoried writer whose companion guard is outside its fenced block', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const writer =
      'oat project push "$PROJECT_PATH" --message "chore(oat): persist artifacts"';
    const guard =
      'PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1';
    const skillPath = await createSkillFile(
      root,
      'oat-project-separated-guard',
      `${validSkillContent('oat-project-separated-guard')}\n\n\`\`\`bash\n${guard}\n\`\`\`\n\n\`\`\`bash\n${writer}\n\`\`\`\n`,
    );
    const inventoryPath = await createSyncedBookkeepingInventory(root, [
      {
        file: '.agents/skills/oat-project-separated-guard/SKILL.md',
        anchor: writer,
        guard: 'project-scope',
        kind: 'write',
      },
    ]);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: inventoryPath,
      message: `Synced-bookkeeping write site lacks its companion guard in the same function or fenced block: ${skillPath}: ${writer}`,
    });
  });

  it('reports a second writer site in an already inventoried lifecycle file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const guard =
      'PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1';
    const firstWriter =
      'oat project push "$PROJECT_PATH" --message "chore(oat): persist first"';
    const secondWriter =
      'oat project push "$PROJECT_PATH" --message "chore(oat): persist second"';
    const skillPath = await createSkillFile(
      root,
      'oat-project-second-writer',
      `${validSkillContent('oat-project-second-writer')}\n\n\`\`\`bash\n${guard}\n${firstWriter}\n\`\`\`\n\n\`\`\`bash\n${guard}\n${secondWriter}\n\`\`\`\n`,
    );
    const inventoryPath = await createSyncedBookkeepingInventory(root, [
      {
        file: '.agents/skills/oat-project-second-writer/SKILL.md',
        anchor: firstWriter,
        guard: 'project-scope',
        kind: 'write',
      },
    ]);

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: inventoryPath,
      message: `Lifecycle project-artifact writer site is missing from synced-bookkeeping inventory: ${skillPath}: ${secondWriter}`,
    });
  });

  it('anchors wave gate bookkeeping to an executable guarded push', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillPath = join(
      repoRoot,
      '.agents',
      'skills',
      'oat-wave-execute',
      'SKILL.md',
    );
    const inventoryPath = join(
      repoRoot,
      'packages',
      'cli',
      'src',
      'validation',
      'synced-bookkeeping-sites.json',
    );
    const skill = await readFile(skillPath, 'utf8');
    const inventory = JSON.parse(
      await readFile(inventoryPath, 'utf8'),
    ) as Array<{
      file: string;
      anchor: string;
      guard: string;
      kind: string;
    }>;
    const sites = inventory.filter(
      (entry) => entry.file === '.agents/skills/oat-wave-execute/SKILL.md',
    );

    expect(sites).toEqual([
      {
        file: '.agents/skills/oat-wave-execute/SKILL.md',
        anchor:
          'PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)',
        kind: 'resolve',
        guard: 'canonical-resolution',
      },
      {
        file: '.agents/skills/oat-wave-execute/SKILL.md',
        anchor:
          'oat project push "$PROJECT_PATH" --message "chore(oat): record wave plan gate"',
        kind: 'write',
        guard: 'project-scope',
      },
    ]);
    expect(skill).toMatch(
      /```bash\nPROJECT_PATH=\$\(oat config get activeProject[\s\S]*?PROJECT_SCOPE=\$\(oat project scope "\$PROJECT_PATH" --format value\)[\s\S]*?if \[ "\$PROJECT_SCOPE" = "synced" \]; then\n  oat project push "\$PROJECT_PATH" --message "chore\(oat\): record wave plan gate"[\s\S]*?else[\s\S]*?OWNED_COMMIT_PATHS=\("\$\{WAVE_GATE_OUTPUT_PATHS\[@\]\}"\)[\s\S]*?oat internal commit-paths --identity [^\n]+--message "chore\(oat\): record wave plan gate" -- "\$\{OWNED_COMMIT_PATHS\[@\]\}" \|\| exit 1\nfi\n```/,
    );
  });

  it('does not warn when a configured gate targets a gateable skill', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-gateable',
      validGateableSkillContent('oat-gateable'),
    );

    const result = await validateOatSkills(root, {
      gateSkillNames: ['oat-gateable'],
    });

    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([]);
  });

  it('warns when a configured gate targets a skill without oat_gateable true', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-not-gateable',
      validSkillContent('oat-not-gateable'),
    );

    const result = await validateOatSkills(root, {
      gateSkillNames: ['oat-not-gateable'],
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message: 'Configured gate targets skill without oat_gateable: true',
        severity: 'warning',
      }),
    ]);
  });

  it('warns when a configured gate targets an unknown skill', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await mkdir(join(root, '.agents', 'skills'), { recursive: true });

    const result = await validateOatSkills(root, {
      gateSkillNames: ['oat-unknown'],
    });

    expect(result.validatedSkillCount).toBe(0);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: join(root, '.agents', 'skills', 'oat-unknown', 'SKILL.md'),
        message: 'Configured gate targets unknown skill: oat-unknown',
        severity: 'warning',
      }),
    ]);
  });

  it('reports frontmatter name mismatch with directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-name-mismatch',
      [
        '---',
        'name: oat-other-name',
        'description: Use when validating name matching behavior. Provides fixture content for name checks.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message:
          'Frontmatter name must match directory name (expected: oat-name-mismatch, found: oat-other-name)',
      }),
    ]);
  });

  it('reports description that does not start with an allowed trigger stem', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-bad-description-prefix',
      [
        '---',
        'name: oat-bad-description-prefix',
        'description: This description does not use the required prefix.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message:
          'Frontmatter description must start with one of: "Use when", "Run when", "Trigger when"',
      }),
    ]);
  });

  it('accepts description that starts with Run when', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-run-when-valid',
      [
        '---',
        'name: oat-run-when-valid',
        'description: Run when validating alternate trigger stems for frontmatter descriptions. Confirms validator flexibility.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([]);
  });

  it('accepts description that starts with Trigger when', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-trigger-when-valid',
      [
        '---',
        'name: oat-trigger-when-valid',
        'description: Trigger when validating alternate trigger stems for frontmatter descriptions. Confirms validator flexibility.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([]);
  });

  it('accepts description that starts with Use when', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-use-when-valid',
      [
        '---',
        'name: oat-use-when-valid',
        'description: Use when validating the default trigger stem for frontmatter descriptions. Confirms validator baseline.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([]);
  });

  it('rejects lowercase trigger stem even if wording matches', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-lowercase-trigger',
      [
        '---',
        'name: oat-lowercase-trigger',
        'description: use when validating case-sensitive trigger stems. This should fail current validation.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message:
          'Frontmatter description must start with one of: "Use when", "Run when", "Trigger when"',
      }),
    ]);
  });

  it('reports description longer than 500 characters', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const longDescription = `Use when validating description length enforcement. ${'x'.repeat(460)}`;
    const skillPath = await createSkillFile(
      root,
      'oat-description-too-long',
      [
        '---',
        'name: oat-description-too-long',
        `description: ${longDescription}`,
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message: expect.stringContaining(
          'Frontmatter description exceeds 500 characters',
        ),
      }),
    ]);
  });

  it('does not report a description longer than 500 characters for a non-oat-* skill', async () => {
    // Scoping backstop for the standing claim the authoring skills now make:
    // OAT's 500-character description rule is enforced by `validateOatSkills`
    // for `oat-*` skills only. The fixture is the same over-length description
    // the positive case above uses; only the directory name differs, so a
    // failure here means the filter — not the length check — moved.
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const longDescription = `Use when validating description length enforcement. ${'x'.repeat(460)}`;
    expect(longDescription.length).toBeGreaterThan(500);
    await createSkillFile(
      root,
      'agnostic-description-too-long',
      [
        '---',
        'name: agnostic-description-too-long',
        `description: ${longDescription}`,
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Demo',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(
      result.findings.filter((finding) =>
        finding.message.includes('exceeds 500 characters'),
      ),
    ).toEqual([]);
    expect(result.validatedSkillCount).toBe(0);
  });

  it('accepts valid semver version frontmatter when present', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-semver-valid',
      [
        '---',
        'name: oat-semver-valid',
        'version: 1.2.3',
        'description: Use when validating optional semver version metadata in frontmatter.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    // A top-level `version` still resolves, but it is the deprecated alias and
    // is now reported as a blocking error rather than a warning.
    expect(result.findings).toEqual([
      {
        file: join(root, '.agents', 'skills', 'oat-semver-valid', 'SKILL.md'),
        code: 'skill-version-alias',
        severity: 'error',
        message:
          'Frontmatter version 1.2.3 uses the deprecated top-level alias; move it to metadata.version (metadata.version wins when both are present)',
      },
    ]);
  });

  it('reports invalid semver version frontmatter', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-semver-invalid',
      [
        '---',
        'name: oat-semver-invalid',
        // Quoted: an unquoted 1.2 is the *number* 1.2, which is an unusable
        // declaration rather than an invalid semver string.
        "version: '1.2'",
        'description: Use when validating invalid semver version metadata in frontmatter.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message: 'Frontmatter version must be valid semver (e.g., 1.0.0)',
      }),
      // The value is usable, just not semver, so the alias error fires too.
      aliasFinding(skillPath, '1.2'),
    ]);
  });

  it('requires bundled oat skill files to include valid semver versions', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const bundleInventoryPath = join(
      repoRoot,
      'packages',
      'cli',
      'scripts',
      'bundle-inputs.mjs',
    );
    const { stdout } = await execFileAsync(
      process.execPath,
      [bundleInventoryPath, '--json'],
      { encoding: 'utf8' },
    );
    const inventory = JSON.parse(stdout) as { skills: string[] };
    const bundledSkills = inventory.skills.filter((name) =>
      name.startsWith('oat-'),
    );

    expect(bundledSkills.length).toBeGreaterThan(0);

    for (const skillName of bundledSkills) {
      const skillPath = join(
        repoRoot,
        '.agents',
        'skills',
        skillName,
        'SKILL.md',
      );
      const content = await readFile(skillPath, 'utf8');
      const resolved = resolveDeclaredVersion(content);
      expect(resolved, skillName).not.toBeNull();
      expect(resolved?.conflict, skillName).toBeUndefined();
      expect(resolved?.version, skillName).toMatch(/^\d+\.\d+\.\d+$/);
      // Every bundled skill declares its version under `metadata` only; the
      // top-level key is the deprecated alias and no longer appears in the
      // bundled tree.
      expect(resolved?.source, skillName).toBe('metadata');
    }
  });

  it('requires all repo skill files to include valid semver versions', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillsRoot = join(repoRoot, '.agents', 'skills');
    const entries = await readdir(skillsRoot, { withFileTypes: true });
    const skillDirs = entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();

    expect(skillDirs.length).toBeGreaterThan(0);

    const invalidVersions: string[] = [];
    const aliasDeclarations: string[] = [];
    for (const skillName of skillDirs) {
      const skillPath = join(skillsRoot, skillName, 'SKILL.md');
      const content = await readFile(skillPath, 'utf8');
      const resolved = resolveDeclaredVersion(content);
      const version = resolved?.version;
      if (
        !version ||
        resolved?.conflict !== undefined ||
        !/^\d+\.\d+\.\d+$/.test(version)
      ) {
        invalidVersions.push(`${skillName}: ${version ?? '<missing>'}`);
      }
      // The resolved source is not enough on its own: a skill carrying both
      // declarations with the same value still resolves from `metadata`
      // without a conflict, so the retired alias is asserted against the
      // frontmatter block directly.
      if (resolved?.source !== 'metadata') {
        aliasDeclarations.push(
          `${skillName}: source ${resolved?.source ?? '<none>'}`,
        );
      }
      const block = getFrontmatterBlock(content);
      if (block !== null && /^version:[ \t]/m.test(block)) {
        aliasDeclarations.push(`${skillName}: column-0 version: line`);
      }
    }

    expect(invalidVersions).toEqual([]);
    expect(aliasDeclarations).toEqual([]);
  });

  it('declares allowed-tools as a comma-separated list in every canonical skill', async () => {
    // OAT never parses this separator: `validateOatSkills` only checks that the
    // key is present and `commands/tools/info` reads the raw scalar. The comma
    // form is therefore an authoring convention, and this sweep is what keeps
    // the documented convention and the corpus from drifting apart.
    const repoRoot = join(process.cwd(), '..', '..');
    const skillsRoot = join(repoRoot, '.agents', 'skills');
    const entries = await readdir(skillsRoot, { withFileTypes: true });
    const skillDirs = entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();

    expect(skillDirs.length).toBeGreaterThan(0);

    // A single tool token: an identifier, optionally with a parenthesised
    // scope such as `Bash(git:*)`, or a wildcard such as `mcp__*`. A value
    // that space-separates two tools fails to match as one token.
    const singleToolToken = /^[A-Za-z_][A-Za-z0-9_*-]*(\(.*\))?$/;
    const offenders: string[] = [];
    let declaringSkills = 0;

    for (const skillName of skillDirs) {
      const content = await readFile(
        join(skillsRoot, skillName, 'SKILL.md'),
        'utf8',
      );
      const block = getFrontmatterBlock(content);
      const declared = block?.match(/^allowed-tools:[ \t]*(.+)$/m)?.[1]?.trim();
      if (declared === undefined || declared.length === 0) {
        continue;
      }
      declaringSkills += 1;

      // Split on commas outside parentheses so a scoped value such as
      // `Bash(git:*, gh:*)` stays one token (the house form writes separate
      // entries, but the scoped form is legitimate and must not false-positive).
      const segments = declared
        .split(/,(?![^(]*\))/)
        .map((segment) => segment.trim());
      // A single-token value such as `Read` carries no separator and passes.
      if (segments.length === 1 && singleToolToken.test(segments[0]!)) {
        continue;
      }
      if (segments.length < 2) {
        offenders.push(`${skillName}: ${declared}`);
        continue;
      }
      for (const segment of segments) {
        if (!singleToolToken.test(segment)) {
          offenders.push(`${skillName}: ${declared}`);
          break;
        }
      }
    }

    expect(offenders).toEqual([]);
    expect(declaringSkills).toBeGreaterThan(0);
  });

  it('keeps every version pinned in this file equal to the file it pins', async () => {
    // Each pin below is an exact assertion about one canonical file's declared
    // version. Repointing them by hand after a bump is how a pin silently goes
    // stale against a skill it no longer describes, so the pins are read back
    // out of this file's own source and re-checked against the tree. A pin that
    // drifts is a failure here rather than a passing assertion about nothing.
    const repoRoot = join(process.cwd(), '..', '..');
    const source = await readFile(fileURLToPath(import.meta.url), 'utf8');

    const pins = new Map<string, string>();
    for (const [, target, version] of source.matchAll(
      /\[\s*'([\w./@-]+)',\s*'(\d+\.\d+\.\d+)'\s*\]/g,
    )) {
      pins.set(target!, version!);
    }
    for (const [, target, version] of source.matchAll(
      /skillName:\s*'([\w.-]+)',\s*\n\s*version:\s*'(\d+\.\d+\.\d+)'/g,
    )) {
      pins.set(target!, version!);
    }

    // A regex that stops matching would turn this guard into a no-op, so the
    // pin count is itself asserted (32 pins at the metadata.version migration,
    // 2026-09-08).
    expect(pins.size).toBeGreaterThanOrEqual(30);

    const stale: string[] = [];
    for (const [target, pinned] of pins) {
      const relativePath = target.includes('/')
        ? target
        : `.agents/skills/${target}/SKILL.md`;
      const absolutePath = join(repoRoot, relativePath);
      if (!existsSync(absolutePath)) {
        stale.push(`${relativePath}: pinned ${pinned} but the file is missing`);
        continue;
      }
      const resolved = resolveDeclaredVersion(
        await readFile(absolutePath, 'utf8'),
      );
      if (resolved?.version !== pinned) {
        stale.push(
          `${relativePath}: pinned ${pinned}, declared ${resolved?.version ?? '<missing>'}`,
        );
      }
    }

    expect(stale).toEqual([]);
  });

  it('tracks the current explainer skill family versions', async () => {
    for (const [skillName, expectedVersion] of [
      ['explainer-kit', '3.0.3'],
      ['oat-explainer-kit', '1.0.11'],
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(readDeclaredVersion(content), skillName).toBe(expectedVersion);
    }
  });

  it('keeps the explainer skill family on the generate contract', async () => {
    const [coreContract, adapterSkill] = await Promise.all([
      readRepoFile(
        '.agents/skills/explainer-kit/scripts/lib/package-coverage.mjs',
      ),
      readRepoFile('.agents/skills/oat-explainer-kit/SKILL.md'),
    ]);

    expect(coreContract).toContain('explainer-kit.package-coverage/v3');
    expect(coreContract).toContain(
      'export function validateImmutablePackageEvidence',
    );
    expect(adapterSkill).toMatch(/^## Generate$/m);
    expect(adapterSkill).toContain(
      'Before reading OAT config or preparing a bundle',
    );
    expect(adapterSkill).toContain('`explainer-kit.manifest/v2`');
  });

  it('keeps agent-instructions delta analysis aligned with numbered steps', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-agent-instructions-analyze/SKILL.md',
    );

    expect(readDeclaredVersion(content)).toBe('1.13.0');
    expect(content).toMatch(
      /coverage gap assessment \(Step 4\)[^\n]*affected directories/,
    );
    expect(content).toMatch(
      /drift detection \(Step 6\)[^\n]*affected directories/,
    );
    expect(content).toContain(
      'Quality evaluation (Step 3) always runs on ALL instruction files regardless of mode.',
    );
    expect(content).toMatch(
      /^### Step 7: Cross-Format Consistency \(Multi-Provider Only\)$/m,
    );
  });

  it('documents gate review provenance in review-provide and keeps model invocation gated', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );

    expect(content).toMatch(/^disable-model-invocation:\s*false$/m);
    expect(content).toMatch(/## Model Invocation Gate/);
    expect(content).toMatch(/explicit review asks/i);
    expect(content).toMatch(
      /confirms? a previously offered project-review step/i,
    );
    expect(content).toMatch(
      /oat_review_invocation:\s*\{\s*manual\|auto\|gate\s*\}/,
    );
    expect(content).toMatch(/`gate`/);
    expect(content).toMatch(/normal stateful review-provide behavior/i);
  });

  it('allows review-provide to run the full stateful review workflow', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );
    const allowedTools = content.match(/^allowed-tools:\s*(.+)$/m)?.[1] ?? '';

    for (const requiredTool of [
      'Read',
      'Glob',
      'Grep',
      'Write',
      'Edit',
      'Bash(git:*)',
      'Bash(oat:*)',
      'Bash(pnpm:*)',
    ]) {
      expect(allowedTools).toContain(requiredTool);
    }
  });

  it('documents gate invocation as autonomous receive disposition', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-review-receive/SKILL.md',
    );

    expect(content).toMatch(/oat_review_invocation/);
    expect(content).toMatch(/gate/);
    // A blocking gate is received autonomously (auto-disposition); a passing
    // gate runs the non-pausing judgment sweep. Neither is "standard/manual".
    expect(content).toMatch(/auto-disposition mode/i);
    expect(content).toMatch(/judgment-sweep mode/i);
  });

  it('keeps review artifact intake and disposition in the receiving root', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-review-receive/SKILL.md',
    );

    expect(content).toMatch(
      /receiving\/root agent reads the selected review artifact completely/i,
    );
    expect(content).toMatch(
      /do not delegate review-artifact reading[\s\S]{0,180}disposition judgment[\s\S]{0,120}artifact edits/i,
    );
    expect(content).toMatch(
      /bounded inspection[\s\S]{0,160}related code or evidence[\s\S]{0,180}exclude the review artifact/i,
    );
    expect(content).toMatch(
      /exact `file:line` evidence[\s\S]{0,180}receiving\/root agent/i,
    );
  });

  it('requires reviewer artifacts to expose gate-parseable findings counts or sections', async () => {
    const content = await readRepoFile('.agents/agents/oat-reviewer.md');

    expect(content).toMatch(
      /oat_review_invocation:\s*\{\s*manual\|auto\|gate\s*\}/,
    );
    expect(content).toMatch(
      /Findings by severity:\s*\{N\} critical,\s*\{N\} high,\s*\{N\} medium,\s*\{N\} low/,
    );
    expect(content).toMatch(/standard `## Findings` sections/i);
    expect(content).toMatch(/`oat gate review`/);
  });

  it('keeps reviewer-local reconnaissance bounded and advisory', async () => {
    const content = await readRepoFile('.agents/agents/oat-reviewer.md');
    const tools = content.match(/^tools:\s*(.+)$/m)?.[1] ?? '';

    expect(readDeclaredVersion(content)).toBe('1.2.17');
    expect(tools).toContain('Task');
    for (const broadReview of [
      'final code reviews',
      'broad phase/range reviews',
      'docs sweeps',
      'provider-view audits',
    ]) {
      expect(content, broadReview).toContain(broadReview);
    }
    expect(content).toMatch(
      /narrow[\s\S]{0,120}(?:stay|keep)[\s\S]{0,80}inline/i,
    );
    expect(content).toMatch(
      /one bounded[\s\S]{0,120}read-only[\s\S]{0,120}non-recursive[\s\S]{0,160}disjoint/i,
    );
    for (const laneField of [
      'coverage',
      'checks performed',
      'exact `file:line` evidence',
      'gaps',
      'explicit uncertainty',
    ]) {
      expect(content, `lane report ${laneField}`).toContain(laneField);
    }

    expect(content).toContain(
      '${DISPATCH_SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md',
    );
    expect(content).toContain(
      '${ORCHESTRATION_SKILLS_ROOT}/subagent-orchestration/references/model-selection-principles.md',
    );
    expect(content).toMatch(
      /read exactly one[\s\S]{0,220}selection reference[\s\S]{0,220}one matching mechanics reference[\s\S]{0,220}oat-dispatch-subagents\/references/i,
    );
    expect(content).toMatch(/shared `recon` role class/i);
    expect(content).toMatch(
      /capability[\s\S]{0,180}catalog[\s\S]{0,180}model[\s\S]{0,180}effort[\s\S]{0,180}route[\s\S]{0,180}authorization[\s\S]{0,180}launch evidence/i,
    );
    expect(content).toMatch(
      /cheaper\/faster[\s\S]{0,180}only when the host reliably exposes/i,
    );
    expect(content).toMatch(
      /never silently inherit[\s\S]{0,120}primary reviewer's model/i,
    );
    expect(content).toMatch(
      /must not (?:read|load)[\s\S]{0,160}`oat-project-dispatch-subagents`[\s\S]{0,200}project lifecycle phase\/task policy/i,
    );
    expect(content).toMatch(
      /authoritative scope[\s\S]{0,160}before considering delegation/i,
    );
    expect(content).toMatch(
      /directly re-verify[\s\S]{0,180}positive and negative/i,
    );
    for (const primaryOnly of [
      'source validation',
      'reconciliation',
      'synthesis',
      'severity',
      'validation decisions',
      'artifact writing',
      '`StructuredFindings`',
    ]) {
      expect(content, `primary-only ${primaryOnly}`).toContain(primaryOnly);
    }
    expect(content).toMatch(
      /workers[\s\S]{0,200}(?:must not|never)[\s\S]{0,220}mutate files[\s\S]{0,220}(?:final findings|assign severity)/i,
    );
    expect(content).toMatch(
      /unsupported[\s\S]{0,120}unauthorized[\s\S]{0,120}failed[\s\S]{0,120}empty[\s\S]{0,120}malformed[\s\S]{0,220}inline/i,
    );
    expect(content).toMatch(
      /without (?:weakening|downgrading)[\s\S]{0,140}(?:checklist|review coverage)[\s\S]{0,140}output contract/i,
    );
  });

  it('keeps the recon skill worker and its assignment validator out of the reviewer', async () => {
    const content = await readRepoFile('.agents/agents/oat-reviewer.md');

    // Only the recon skill launches recon-worker: it owns the evidence-packet
    // machinery. Reviewer lanes are ordinary read-only sub-agents (GitHub #295
    // is resolved by removing the reviewer's recon-worker path).
    for (const removed of [
      'recon-worker',
      'validate-assignment',
      'RECON_SKILLS_ROOT',
      'Assignment Gate',
      'EXECUTION_TOOL',
      '--pack research',
    ]) {
      expect(content, `reviewer names ${removed}`).not.toContain(removed);
    }
    expect(content).toMatch(
      /lane[\s\S]{0,120}ordinary read-only sub-agent[\s\S]{0,240}generic dispatch contract/i,
    );
  });

  it('classifies reviewer reconnaissance independently from worker authority', async () => {
    const reviewer = await readRepoFile('.agents/agents/oat-reviewer.md');
    const engine = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/SKILL.md',
    );
    const schema = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/references/record-schema.md',
    );
    const cursor = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/references/provider-cursor.md',
    );
    const providerGuidance = [
      await readRepoFile(
        '.agents/skills/subagent-orchestration/references/provider-cursor.md',
      ),
      await readRepoFile(
        '.agents/skills/subagent-orchestration/references/provider-claude.md',
      ),
      await readRepoFile(
        '.agents/skills/subagent-orchestration/references/provider-codex.md',
      ),
    ].join('\n');

    expect(reviewer).toMatch(
      /authoritative (?:commit )?range[\s\S]{0,240}(?:discovery|spec|design|plan|implementation)[\s\S]{0,240}before (?:decomposition|decomposing)/i,
    );
    expect(reviewer).toMatch(
      /role\.class:\s*`?recon`?[\s\S]{0,180}independent[\s\S]{0,180}`task_class`/i,
    );
    for (const field of [
      'task_class',
      'classification_source',
      'classification_reason',
    ]) {
      expect(reviewer, `reviewer-required ${field}`).toContain(field);
      expect(engine, `generic-optional ${field}`).toContain(field);
    }
    expect(engine).toMatch(
      /task-class metadata[\s\S]{0,180}optional[\s\S]{0,180}existing|existing[\s\S]{0,180}optional[\s\S]{0,180}task-class metadata/i,
    );

    for (const taskClass of [
      'mechanical-recon',
      'intelligent-recon',
      'default-implementation',
      'hard-reasoning',
      'consequential',
    ]) {
      expect(reviewer, taskClass).toContain(taskClass);
      expect(engine, taskClass).toContain(taskClass);
    }
    expect(`${reviewer}\n${engine}`).toMatch(
      /deterministic[\s\S]{0,220}(?:silent-miss|silent miss)[\s\S]{0,260}dispersed context[\s\S]{0,220}ambiguity[\s\S]{0,220}consequence/i,
    );
    expect(`${reviewer}\n${engine}`).toMatch(
      /file count alone[\s\S]{0,100}(?:never|not)[\s\S]{0,100}escalat/i,
    );
    for (const mechanicalExample of [
      'inventories',
      'parity checks',
      'test/lint/format/build',
    ]) {
      expect(`${reviewer}\n${engine}`, mechanicalExample).toContain(
        mechanicalExample,
      );
    }
    expect(`${reviewer}\n${engine}`).toMatch(
      /interpretation[\s\S]{0,180}policy judgment[\s\S]{0,220}(?:stronger|root)/i,
    );

    for (const recordField of [
      'task_class',
      'model_class_floor',
      'classification_source',
      'classification_reason',
      'floor_satisfaction',
    ]) {
      expect(schema, `dispatch record ${recordField}`).toContain(recordField);
    }
    const homogeneousWave =
      engine.match(/^## Homogeneous Recon Waves\n([\s\S]*?)(?=^## )/m)?.[1] ??
      '';
    const reconWaveSchema =
      schema.match(/^## Recon Wave\n([\s\S]*?)(?=^## )/m)?.[1] ?? '';
    for (const waveAxis of [
      'reasoning_mode_selector',
      'service_tier_selector',
      'guidance_reference',
      'guidance_version',
      'guidance_verified_at',
      'guidance_status',
    ]) {
      expect(homogeneousWave, `homogeneous wave ${waveAxis}`).toContain(
        waveAxis,
      );
      expect(reconWaveSchema, `recon-wave schema ${waveAxis}`).toContain(
        waveAxis,
      );
    }
    expect(homogeneousWave).toMatch(
      /identically\s+present\s+or\s+absent[\s\S]{0,200}identical\s+values/i,
    );
    expect(reconWaveSchema).toMatch(
      /identically\s+present\s+or\s+absent[\s\S]{0,200}identical\s+values/i,
    );
    expect(`${engine}\n${schema}`).toMatch(
      /homogeneous[\s\S]{0,240}task_class[\s\S]{0,160}model_class_floor[\s\S]{0,180}(?:identical|match)/i,
    );
    expect(`${engine}\n${schema}`).toMatch(
      /caller-inline[\s\S]{0,180}allow_below_task_class_floor:\s*false/i,
    );
    expect(`${engine}\n${schema}`).toMatch(
      /explicit-downgrade[\s\S]{0,240}(?:without|omit|absent|unconstrained)[\s\S]{0,160}(?:task class|class floor|task-class)/i,
    );

    expect(cursor).toContain('providers.cursor.dispatchArgs.variant');
    expect(cursor).toMatch(
      /outer lifecycle[\s\S]{0,220}exact[\s\S]{0,180}resolver/i,
    );
    expect(cursor).toMatch(
      /reviewer-local[\s\S]{0,240}`generalPurpose`[\s\S]{0,240}exact-native-model-choice/i,
    );
    expect(cursor).toMatch(
      /does not[\s\S]{0,160}(?:reconstruct|parse)[\s\S]{0,160}lifecycle variant/i,
    );
    expect(providerGuidance).toMatch(
      /(?:active|current) (?:user and repository|user\/repository) instructions[\s\S]{0,200}(?:override|precedence|first)/i,
    );

    for (const rootOnly of [
      'verification',
      'reconciliation',
      'severity',
      'validation decisions',
      'output',
    ]) {
      expect(reviewer, `root-only ${rootOnly}`).toContain(rootOnly);
    }
  });

  it('keeps recon economy subordinate to explicit model-class floors', async () => {
    const engine = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/SKILL.md',
    );
    const schema = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/references/record-schema.md',
    );
    const cursor = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/references/provider-cursor.md',
    );
    const reconRow =
      engine.match(/^\|\s*`recon`\s*\|(.+)\|$/m)?.[1]?.trim() ?? '';

    expect(reconRow).toMatch(/read-only[\s\S]*bounded/i);
    expect(reconRow).toMatch(
      /(?:task_class|model_class_floor)[\s\S]*(?:at or above|meet|satisf)/i,
    );
    expect(reconRow).toMatch(
      /economical[\s\S]*(?:only|when)[\s\S]*(?:no|without|absent|unconstrained)[\s\S]*(?:task_class|class floor|task-class)/i,
    );
    expect(reconRow).not.toMatch(
      /(?:all|every|universal)[\s\S]*economical|economical[\s\S]*(?:all|every|universal)/i,
    );

    expect(engine).toMatch(
      /class-constrained recon[\s\S]{0,260}(?:at or above|meet|satisf)[\s\S]{0,220}`model_class_floor`/i,
    );
    expect(`${engine}\n${schema}`).toMatch(
      /floor_satisfaction:\s*unsatisfied[\s\S]{0,240}caller-inline/i,
    );
    expect(engine).toMatch(
      /unconstrained legacy recon[\s\S]{0,120}no `task_class` supplied/i,
    );
    expect(engine).toMatch(
      /unconstrained legacy recon[\s\S]{0,180}economical target/i,
    );

    expect(cursor).toMatch(
      /exact model choice[\s\S]{0,40}advertised by the current nested dispatcher/i,
    );
    expect(cursor).toContain(
      'model_selector_granularity: exact-native-model-choice',
    );
    expect(schema).toContain(
      'model_selector_granularity: exact-native-model-choice',
    );
    expect(`${cursor}\n${schema}`).not.toMatch(
      /model_selector_granularity:\s*exact-native-enum/i,
    );
  });

  it('keeps review orchestration evidence artifact-owned and root-logged', async () => {
    const reviewer = await readRepoFile('.agents/agents/oat-reviewer.md');
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const phaseExecution = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const reviewProvide = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );
    const artifactConfirmation =
      reviewer.match(
        /### Step 9: Return Confirmation[\s\S]*?(?=## Structured-Output Mode)/,
      )?.[0] ?? '';
    const reviewProvideHandoff =
      reviewProvide.match(
        /### Step 8\.5: Validate Review Orchestration and Append Root Log[\s\S]*?(?=### Step 9:)/,
      )?.[0] ?? '';
    const implementationSummary =
      implement.match(
        /## Project Log Append Points[\s\S]*?(?=## Autonomy Policy)/,
      )?.[0] ?? '';
    const implementationHandoff =
      phaseExecution.match(
        /### Per-Phase Review[\s\S]*?(?=#### Bounded Fix and Re-Review Loop)/,
      )?.[0] ?? '';

    expect(reviewer).toMatch(
      /delegated reconnaissance[\s\S]{0,180}(?:attempted|attempt)[\s\S]{0,220}`?## Review Orchestration`?/i,
    );
    expect(
      artifactConfirmation.match(
        /^\*\*Reconnaissance:\*\* \{attempted \| not-attempted\}$/gm,
      ),
    ).toHaveLength(1);
    expect(artifactConfirmation).toMatch(
      /exactly one[\s\S]{0,180}(?:attempted|not-attempted)/i,
    );
    for (const field of [
      'waves',
      'task classes',
      'classification rationale',
      'selected targets',
      'acceptance',
      'outcomes',
      'floor satisfaction',
      'fallback',
      'primary reconciliation',
    ]) {
      expect(reviewer, `review orchestration ${field}`).toMatch(
        new RegExp(field.replaceAll(' ', '\\s+'), 'i'),
      );
    }
    expect(reviewer).toMatch(
      /(?:reviewer|primary reviewer)[\s\S]{0,220}workers[\s\S]{0,220}(?:never|must not)[\s\S]{0,160}(?:write|modify)[\s\S]{0,120}`?project-log\.md`?/i,
    );
    expect(reviewer).toMatch(
      /structured-output mode[\s\S]{0,300}orchestration[\s\S]{0,180}`summary`/i,
    );

    for (const [name, rootWorkflow, orchestrationHandoff] of [
      ['project implement summary', implement, implementationSummary],
      [
        'project implement',
        `${implement}\n${phaseExecution}`,
        implementationHandoff,
      ],
      ['project review provide', reviewProvide, reviewProvideHandoff],
    ] as const) {
      expect(
        orchestrationHandoff.match(/^- `\*\*Reconnaissance:\*\* attempted`$/gm),
        `${name} attempted signal cardinality`,
      ).toHaveLength(1);
      expect(
        orchestrationHandoff.match(
          /^- `\*\*Reconnaissance:\*\* not-attempted`$/gm,
        ),
        `${name} not-attempted signal cardinality`,
      ).toHaveLength(1);
      for (const rejectedSignal of ['missing', 'duplicate', 'invalid']) {
        expect(
          orchestrationHandoff,
          `${name} ${rejectedSignal} signal fails closed`,
        ).toMatch(
          new RegExp(
            `${rejectedSignal}[\\s\\S]{0,180}(?:incomplete-artifact error|stop|fail closed)`,
            'i',
          ),
        );
      }
      expect(
        orchestrationHandoff,
        `${name} consumes signal before validation or bookkeeping`,
      ).toMatch(
        /Before validating[\s\S]{0,180}(?:review artifact|artifact scope)[\s\S]{0,180}(?:updating|project bookkeeping)[\s\S]{0,120}consume[\s\S]{0,120}brief artifact-mode confirmation/i,
      );
      expect(orchestrationHandoff, `${name} attempted branch`).toMatch(
        /`attempted`[\s\S]{0,320}complete[\s\S]{0,180}`## Review Orchestration`[\s\S]{0,360}append[\s\S]{0,100}exactly once/i,
      );
      expect(orchestrationHandoff, `${name} not-attempted branch`).toMatch(
        /`not-attempted`[\s\S]{0,280}(?:must not|no)[\s\S]{0,180}`## Review Orchestration`[\s\S]{0,320}(?:must not|do not|no)[\s\S]{0,140}(?:log entry|`oat project log append`)/i,
      );
      expect(rootWorkflow, `${name} artifact validation`).toMatch(
        /validat(?:e|es|ing)[\s\S]{0,180}review artifact[\s\S]{0,240}orchestration/i,
      );
      expect(rootWorkflow, `${name} root log append`).toMatch(
        /oat project log append[\s\S]{0,260}(?:review artifact|artifact path)|(?:review artifact|artifact path)[\s\S]{0,260}oat project log append/i,
      );
      expect(rootWorkflow, `${name} one structural entry`).toMatch(
        /one (?:concise )?structural (?:project-log )?entry/i,
      );
    }
  });

  it('pins deferred reviewer reconnaissance safety assertions', async () => {
    const content = await readRepoFile('.agents/agents/oat-reviewer.md');

    expect(content).toMatch(
      /(?:never|must not) hard-code provider model names/i,
    );
    expect(
      content.match(/Capability-check reviewer-local delegation once\./g),
    ).toHaveLength(1);
    expect(content).toMatch(
      /workers[\s\S]{0,180}must not[\s\S]{0,300}review artifacts[\s\S]{0,160}`StructuredFindings`[\s\S]{0,180}either output sink/i,
    );
  });

  it('requires gate review guidance to copy configured invocation metadata without inference', async () => {
    for (const path of [
      '.agents/agents/oat-reviewer.md',
      '.agents/skills/oat-project-review-provide/SKILL.md',
    ]) {
      const content = await readRepoFile(path);
      for (const field of [
        'oat_gate_run_id',
        'oat_gate_target',
        'oat_gate_runtime',
        'oat_invocation_model',
        'oat_invocation_reasoning_effort',
        'oat_invocation_source',
      ]) {
        expect(content, `${path} gate field ${field}`).toContain(field);
      }
      expect(content, `${path} exact-copy contract`).toMatch(
        /copy.*(?:exact|verbatim)/i,
      );
      expect(content, `${path} no command inference`).toMatch(
        /do not (?:parse|derive)[\s\S]{0,180}(?:command|baseCommand)/i,
      );
      expect(content, `${path} self-report separation`).toMatch(
        /self-report(?:ed)?[\s\S]{0,120}non-authoritative/i,
      );
    }
  });

  it('marks lite, quick-start, and import-plan as gateable lifecycle skills', async () => {
    for (const skillName of [
      'oat-project-quick-start',
      'oat-project-lite',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const frontmatter = getFrontmatterForTest(content);

      expect(frontmatter, `${skillName} frontmatter`).toMatch(
        /^oat_gateable:\s*true$/m,
      );
    }
  });

  it('adds Gate Execution steps to lite, quick-start, and import-plan', async () => {
    for (const skillName of [
      'oat-project-quick-start',
      'oat-project-lite',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );

      expect(content, `${skillName} gate section`).toMatch(
        /^### Gate Execution$/m,
      );
      expect(content, `${skillName} gate command`).toMatch(/oat gate /);
    }
  });

  it('runs lifecycle exit gates before their completion boundaries', async () => {
    for (const {
      skillName,
      version,
      finalizedHeading,
      gateHeading,
      completionHeading,
      noGateNextStep,
    } of [
      {
        skillName: 'oat-project-discover',
        version: '2.2.17',
        finalizedHeading:
          '### Step 11: Human-in-the-Loop Lifecycle (HiLL) Gate (If Configured)',
        gateHeading: '### Step 12: Gate Execution',
        completionHeading: '### Step 13: Mark Discovery Complete',
        noGateNextStep: 'Step 13',
      },
      {
        skillName: 'oat-project-design',
        version: '2.3.14',
        finalizedHeading:
          '### Step 6: User-Review Gate (commit-first ordering)',
        gateHeading: '### Step 7: Gate Execution',
        completionHeading:
          '### Step 8: Approval — Mark Design Complete and Update HiLL State',
        noGateNextStep: 'Step 8',
      },
      {
        skillName: 'oat-project-plan',
        version: '1.4.25',
        finalizedHeading: '### Step 12.5: Run Plan Artifact Review Loop',
        gateHeading: '### Gate Execution',
        completionHeading: '### Step 13: Mark Plan Complete',
        noGateNextStep: 'Step 13',
      },
      {
        skillName: 'oat-project-quick-start',
        version: '2.3.31',
        finalizedHeading: '### Step 3.6: Run Plan Artifact Review Loop',
        gateHeading: '### Gate Execution',
        completionHeading:
          '### Step 3.7: Record Review Disposition and Mark Plan Complete',
        noGateNextStep: 'Step 3.7',
      },
      {
        skillName: 'oat-project-lite',
        version: '1.1.19',
        finalizedHeading: '### Step 6: Run Plan Artifact Review Loop',
        gateHeading: '### Gate Execution',
        completionHeading: '### Step 7: Mark Plan Complete and Hand Off',
        noGateNextStep: 'Step 7',
      },
      {
        skillName: 'oat-project-implement',
        version: '2.3.34',
        finalizedHeading: '### Step 13: Trigger Final Review',
        gateHeading: '### Step 14: Gate Execution',
        completionHeading: '### Step 16: Mark Implementation Complete',
        noGateNextStep: 'Step 15',
      },
    ] as const) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const finalizedIndex = content.indexOf(finalizedHeading);
      const gateIndex = content.indexOf(gateHeading);
      const completionIndex = content.indexOf(completionHeading);

      expect(readDeclaredVersion(content), skillName).toBe(version);
      expect(
        gateIndex,
        `${skillName} gate follows artifact finalization`,
      ).toBeGreaterThan(finalizedIndex);
      expect(
        completionIndex,
        `${skillName} completion follows the configured gate`,
      ).toBeGreaterThan(gateIndex);
      expect(
        content.slice(completionIndex),
        `${skillName} completion requires a resolved gate`,
      ).toMatch(/only after the configured gate passes or resolves/i);
      expect(
        content.slice(gateIndex, completionIndex),
        `${skillName} blocked gates preserve resumable in-progress state`,
      ).toMatch(
        /ends in `block` after attempts are exhausted[\s\S]*unresolved\s+`prompt` boundary[\s\S]*completion steps below MUST NOT run[\s\S]*stays `in_progress` and resumable/,
      );
      expect(
        content.slice(gateIndex, completionIndex),
        `${skillName} no-gate path continues into completion`,
      ).toMatch(
        new RegExp(
          `no gate\\s+is configured; proceed directly\\s+to the completion steps in ${noGateNextStep.replace('.', '\\.')} below`,
        ),
      );
      expect(
        content.slice(gateIndex, completionIndex),
        `${skillName} gate section must not short-circuit completion`,
      ).not.toContain('the skill is complete');
    }

    const discover = await readRepoFile(
      '.agents/skills/oat-project-discover/SKILL.md',
    );
    expect(discover).toMatch(
      /Unresolved Critical review findings always stop\s+autonomous discovery progression,[\s\S]*record the blocker and leave the project resumable\./,
    );

    const plan = await readRepoFile('.agents/skills/oat-project-plan/SKILL.md');
    const parallelIndex = plan.indexOf(
      '### Step 12.1: Propose Parallel Groups (Optional)',
    );
    const artifactReviewIndex = plan.indexOf(
      '### Step 12.5: Run Plan Artifact Review Loop',
    );
    const gateIndex = plan.indexOf('### Gate Execution');
    expect(
      parallelIndex,
      'plan topology is finalized before review',
    ).toBeLessThan(artifactReviewIndex);
    expect(
      artifactReviewIndex,
      'plan artifact review precedes exit gate',
    ).toBeLessThan(gateIndex);
    expect(plan).not.toContain('### Step 14.5: Propose Parallel Groups');
  });

  it('oat-project-lite enforces the single-pause interaction contract', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-lite/SKILL.md',
    );
    const artifacts = await readRepoFile(
      'apps/oat-docs/docs/reference/project-artifacts.md',
    );
    const liteArtifactRow = artifacts
      .split('\n')
      .find((line) => line.startsWith('| `lite`'));
    const interviewStart = content.indexOf(
      '### Step 2: Batched Critical Interview',
    );
    const authoringStart = content.indexOf(
      '### Step 3: Author the Single-Phase Plan',
    );
    const interview = content.slice(interviewStart, authoringStart);
    const approvalStart = content.indexOf('### Step 4: Single Approval Gate');
    const dispatchStart = content.indexOf(
      '### Step 5: Resolve Dispatch Ceiling',
    );
    const approval = content.slice(approvalStart, dispatchStart);
    const persistence = content.slice(
      content.indexOf('## Artifact Persistence (Required)'),
      content.indexOf('### Step 0 (Preflight): Inherited Git State'),
    );

    expect(interviewStart).toBeGreaterThanOrEqual(0);
    expect(authoringStart).toBeGreaterThan(interviewStart);
    expect(interview).toMatch(/one batched round/i);
    expect(interview).toMatch(
      /second round only for questions (?:that|which) the first round(?:'s answers)? created/i,
    );
    expect(interview).toMatch(/just proceed[\s\S]*careful assumptions/i);
    expect(content).toContain(
      'oat project promote "$PROJECT_PATH" --to quick --json',
    );
    expect(approval.match(/AskUserQuestion/g)).toHaveLength(1);
    expect(content.match(/AskUserQuestion/g)).toHaveLength(2);
    expect(content).not.toMatch(/^### .*HiLL/m);
    expect(content).not.toMatch(/^### .*Phase Gate/m);
    expect(content).not.toContain('oat_hill_checkpoints');
    expect(interview).toMatch(
      /select exactly one plan content shape: `minimal`,\s*`product`,\s*`technical`, or `both`/i,
    );
    expect(content).toMatch(
      /Product Behavior is a numbered list of testable outcomes/i,
    );
    expect(content).toMatch(
      /Technical Design describes current operation and the\s+proposed changes/i,
    );
    expect(content).toMatch(
      /configuration edit that changes\s+runtime behavior is not minimal/i,
    );
    expect(content).toContain(
      'oat project validate-plan --project-path "$PROJECT_PATH"',
    );
    expect(content).not.toContain('oat project validate-plan "$PROJECT_PATH"');
    expect(content).toMatch(
      /a backticked\s+command or test name, or a `manual:` visual-proof instruction/,
    );
    expect(content).not.toMatch(
      /a backticked\s+command, a test name, or a `manual:` visual-proof instruction/,
    );
    expect(liteArtifactRow).toMatch(
      /Summary.*Decisions.*Assumptions.*Out of Scope.*Validation Criteria/,
    );
    expect(persistence).toMatch(
      /after Step 3[\s\S]*before the Step 4 approval gate/i,
    );
    expect(persistence).toMatch(/after Step 6[\s\S]*before Gate Execution/i);
  });

  it('oat-project-lite registers every interactive gate in the autonomy inventory', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-lite/SKILL.md',
    );
    const contract = await readRepoFile('.agents/docs/autonomy-contract.md');

    expect(content).toMatch(
      /OAT_AUTONOMOUS=1[\s\S]*references\/docs\/autonomy-contract\.md/,
    );
    for (let gate = 1; gate <= 10; gate += 1) {
      const gateId = `LITE-${String(gate).padStart(2, '0')}`;
      expect(content, `${gateId} cited by skill`).toContain(gateId);
      expect(contract, `${gateId} registered`).toMatch(
        new RegExp(`^\\| ${gateId}\\s+\\|`, 'm'),
      );
    }
  });

  it('declares the implementation exit gate as a required top-level closeout capability', async () => {
    const implement = await readRawRepoFile(implementSkillPath);
    const composedImplement = await readRepoFile(implementSkillPath);
    const allowedTools = implement.match(/^allowed-tools:\s*(.+)$/m)?.[1] ?? '';
    const successCriteria = composedImplement.slice(
      composedImplement.indexOf('## Success Criteria'),
    );

    expect(allowedTools).toContain('Bash(oat:*)');
    expect(allowedTools).not.toContain('Bash(oat gate:*)');
    expect(successCriteria).toMatch(
      /configured implementation exit gate[\s\S]{0,240}allowed[\s\S]{0,120}fresh/i,
    );
    expect(successCriteria).toMatch(
      /before[\s\S]{0,180}approval-aware[\s\S]{0,180}completion[\s\S]{0,180}success output/i,
    );
  });

  it('routes lifecycle gate handoff only for receive-eligible corroborated results', async () => {
    for (const skillName of [
      'oat-project-plan',
      'oat-project-implement',
      'oat-project-quick-start',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const gateSection = sliceFromLastGateExecutionHeading(content, skillName);

      expect(gateSection, `${skillName} positive statuses`).toMatch(
        /status.*`ok`.*`blocked`/is,
      );
      expect(gateSection, `${skillName} corroborated handoff`).toMatch(
        /non-null `handoff`.*corroborat/is,
      );
      expect(gateSection, `${skillName} explicit eligibility`).toContain(
        '`receiveEligible: true`',
      );
      expect(gateSection, `${skillName} conjunctive eligibility`).toMatch(
        /all three conditions hold:.*status.*`ok`.*`blocked`.*`receiveEligible: true`.*non-null `handoff`/is,
      );
      expect(gateSection, `${skillName} hard stop`).toContain(
        '`receiveEligible: false`',
      );
      expect(gateSection, `${skillName} targeting failure`).toContain(
        '`targeting_correlation_failed`',
      );
      expect(gateSection, `${skillName} validation failure`).toMatch(
        /`artifact_validation_failed`.*correct.*revalidat/is,
      );
      expect(gateSection, `${skillName} no artifact-path shortcut`).toMatch(
        /artifact path.*never\s+authorizes|never\s+authorize.*artifact path/is,
      );
      expect(
        gateSection,
        `${skillName} no unsafe unconditional handoff`,
      ).not.toContain(
        'regardless of whether the gate ultimately exits zero or nonzero',
      );
      expect(content, `${skillName} durable gate examples`).not.toMatch(
        /dist\/index\.js|node\s+.*\/dist\//,
      );
    }

    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const phaseGateSection = implement.slice(
      implement.indexOf('### Optional External Phase Review Gate'),
      implement.indexOf('### Parallel Group Execution'),
    );
    expect(phaseGateSection).toMatch(
      /all three receive-eligibility\s+conditions must hold:.*status.*`ok`.*`blocked`.*`receiveEligible: true`.*`handoff` is non-null/is,
    );
  });

  it('documents the complete gate result union and receive-eligibility contract', async () => {
    const workflowGates = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/workflow-gates.md',
    );
    const cliReference = await readRepoFile(
      'apps/oat-docs/docs/reference/cli-reference.md',
    );
    const projectReviews = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/reviews/index.md',
    );

    for (const [name, content] of [
      ['workflow gates', workflowGates],
      ['CLI reference', cliReference],
    ] as const) {
      for (const status of [
        'ok',
        'blocked',
        'review_failed',
        'artifact_missing',
        'artifact_validation_failed',
        'targeting_correlation_failed',
      ]) {
        expect(content, `${name} ${status}`).toContain(status);
      }
      expect(content, `${name} positive eligibility`).toMatch(
        /receiveEligible(?:: true|` is `true)|receive-eligible/is,
      );
      expect(content, `${name} conjunctive eligibility`).toMatch(
        /all three conditions hold:.*status.*`ok`.*`blocked`.*`receiveEligible` is `true`.*`handoff` is\s+non-null/is,
      );
      expect(content, `${name} targeting hard stop`).toMatch(
        /targeting_correlation_failed[\s\S]{0,600}(?:do not|must not).*review-receive/i,
      );
      expect(content, `${name} validation revalidation`).toMatch(
        /artifact_validation_failed[\s\S]{0,800}(?:correct|fix)[\s\S]{0,300}revalidat/i,
      );
    }

    expect(workflowGates, 'artifact-missing recovery contract').toMatch(
      /`artifact_missing`[\s\S]{0,300}`receiveEligible: false`[\s\S]{0,500}synchronously awaited child[\s\S]{0,100}start\s+a new gate run[\s\S]{0,150}(?:do not|without).*review-receive/i,
    );
    expect(cliReference, 'artifact-missing recovery guidance').toMatch(
      /`artifact_missing`[\s\S]{0,300}fix synchronous review\/artifact completion and start a new run, without review-receive or same-run remediation/i,
    );

    expect(projectReviews, 'phase gate conjunctive eligibility').toMatch(
      /all three eligibility conditions:.*status.*`ok`.*`blocked`.*`receiveEligible` is `true`.*`handoff` is\s+non-null/is,
    );
  });

  it('requires lifecycle review gates to declare the exported project and remain target-neutral', async () => {
    for (const skillName of [
      'oat-project-plan',
      'oat-project-implement',
      'oat-project-quick-start',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const gateSection = sliceFromLastGateExecutionHeading(content, skillName);

      expect(gateSection, `${skillName} exports PROJECT_PATH`).toContain(
        'export PROJECT_PATH',
      );
      expect(gateSection, `${skillName} declares the review project`).toContain(
        '--project "$PROJECT_PATH"',
      );
      expect(
        gateSection,
        `${skillName} validates stored review commands`,
      ).toMatch(
        /configured review\s+command[\s\S]{0,300}must\s+(?:already\s+)?(?:contain|include)[\s\S]{0,120}--project/i,
      );
      expect(
        gateSection,
        `${skillName} executes the stored command unchanged`,
      ).toMatch(/execute[\s\S]{0,160}exactly as configured/i);
      expect(gateSection, `${skillName} forbids reusable target pins`).toMatch(
        /must not (?:contain|include|add)[\s\S]{0,100}--target/i,
      );
    }
  });

  it('requires every gate-aware lifecycle skill to use canonical structured review commands', async () => {
    for (const skillName of [
      'oat-project-discover',
      'oat-project-design',
      'oat-project-plan',
      'oat-project-quick-start',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const gateSection = sliceFromLastGateExecutionHeading(content, skillName);

      expect(gateSection, `${skillName} canonical review command`).toContain(
        'oat --json gate review --project "$PROJECT_PATH" ...',
      );
      expect(gateSection, `${skillName} global JSON placement`).toMatch(
        /global `--json`[\s\S]{0,100}before `gate review`/i,
      );
      expect(gateSection, `${skillName} rejects legacy placement`).toMatch(
        /reject[\s\S]{0,100}`oat gate review \.\.\.`/i,
      );
      expect(gateSection, `${skillName} forbids argv injection`).toMatch(
        /never inject or append execution-time argv/i,
      );
      expect(gateSection, `${skillName} forbids reusable target pins`).toMatch(
        /must not (?:contain|include|add)[\s\S]{0,100}--target/i,
      );
    }
  });

  it('bridges dynamic planning producer identity only into review gates', async () => {
    for (const skillName of [
      'oat-project-plan',
      'oat-project-quick-start',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const gateSection = content.slice(
        content.lastIndexOf('### Gate Execution'),
      );

      expect(gateSection, `${skillName} dynamic producer variable`).toContain(
        'OAT_GATE_PRODUCER_IDENTITY',
      );
      expect(gateSection, `${skillName} current parent identity`).toMatch(
        /current planning parent[\s\S]{0,220}(?:model|identity)/i,
      );
      expect(gateSection, `${skillName} non-empty identity guard`).toMatch(
        /non-empty[\s\S]{0,180}<model>:declared/i,
      );
      expect(
        gateSection,
        `${skillName} resolved configured command boundary`,
      ).toContain('resolved configured command invokes');
      expect(gateSection, `${skillName} review-only boundary`).toContain(
        '`oat gate review`',
      );
      expect(gateSection, `${skillName} unchanged command execution`).toMatch(
        /execute[\s\S]{0,180}(?:command )?(?:exactly |unchanged)/i,
      );
      expect(gateSection, `${skillName} non-review declaration absent`).toMatch(
        /non-review[\s\S]{0,220}(?:unset|absent|remove)/i,
      );
      expect(gateSection, `${skillName} no static producer flag`).not.toContain(
        '--producer-identity',
      );
    }

    const workflowGates = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/workflow-gates.md',
    );
    expect(workflowGates).toContain('OAT_GATE_PRODUCER_IDENTITY');
    expect(workflowGates).toMatch(
      /explicit `--producer-identity`[\s\S]{0,260}(?:dispatch stamp|stamped)[\s\S]{0,260}environment[\s\S]{0,260}unknown/i,
    );
    expect(workflowGates).toMatch(
      /review-command-only[\s\S]{0,220}(?:non-review|other gate)/i,
    );
    expect(workflowGates).toMatch(
      /producer-neutral[\s\S]{0,220}(?:shared|user)[\s\S]{0,220}config/i,
    );
  });

  it('documents serialized claim recovery and fail-closed acquisition', async () => {
    // Operator recovery guidance must describe the serialized protocol and
    // its refusal behavior; gate command regressions prove actual exclusion.
    const workflowGates = (
      await readRepoFile(
        'apps/oat-docs/docs/workflows/advanced/workflow-gates.md',
      )
    ).replace(/\s+/g, ' ');

    expect(workflowGates).toContain(
      'Recovery and release serialize destructive claim changes with an exclusive `<claim-path>.mutation` directory',
    );
    expect(workflowGates).toContain(
      'Remove that exact guard directory only after verifying that no gate is still using it',
    );
    expect(workflowGates).toContain(
      'The gate warns, exits nonzero with `status: review_failed` and `outcome: review_did_not_complete`, and does not launch a reviewer',
    );
  });

  it('requires the implementation review gate to use global JSON mode', async () => {
    const content = await readRepoFile(implementSkillPath);
    const gateSection = content.slice(
      content.indexOf('### Step 14: Gate Execution'),
      content.indexOf('### Step 15: Final HiLL Closeout Sequence'),
    );

    expect(gateSection).toContain(
      '`oat --json gate review --project "$PROJECT_PATH" ...`',
    );
    expect(gateSection).toMatch(
      /reject[\s\S]{0,100}`oat gate review \.\.\.`[\s\S]{0,140}global `--json`[\s\S]{0,140}before launch/i,
    );
    expect(gateSection).toMatch(
      /migrate[\s\S]{0,180}(?:stored|resolved) declaration[\s\S]{0,180}before execution/i,
    );
    expect(gateSection).not.toMatch(
      /valid reusable shape is\s+`oat gate review --project/i,
    );
  });

  it('documents lifecycle review-project migration without provider target pins', async () => {
    const workflowGates = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/workflow-gates.md',
    );
    const contributingSkills = await readRepoFile(
      'apps/oat-docs/docs/contributing/skills.md',
    );

    for (const [path, content] of [
      ['workflow-gates.md', workflowGates],
      ['contributing/skills.md', contributingSkills],
    ] as const) {
      expect(content, `${path} project declaration`).toContain(
        '--project "$PROJECT_PATH"',
      );
      expect(content, `${path} exported project path`).toContain(
        'export PROJECT_PATH',
      );
      expect(content, `${path} target neutrality`).toMatch(
        /(?:omit|must not (?:contain|include|add))[\s\S]{0,120}--target/i,
      );
    }

    expect(workflowGates).toMatch(
      /migrat[\s\S]{0,500}current project[\s\S]{0,500}--project "\$PROJECT_PATH"/i,
    );
    const reusableReviewCommands = [
      ...workflowGates.matchAll(
        /--command '([^']*oat (?:--json )?gate review[^']*)'/g,
      ),
    ].map((match) => match[1] ?? '');
    expect(reusableReviewCommands.length).toBeGreaterThan(0);
    for (const command of reusableReviewCommands) {
      expect(command).toContain('--project "$PROJECT_PATH"');
      expect(command).not.toContain('--target');
    }
    expect(workflowGates).toContain('projectResolutionSource: declared');
    expect(workflowGates).toContain('active-project');
    expect(workflowGates).toContain('single-candidate');
    expect(workflowGates).toMatch(/targeting_correlation_failed/);
    expect(workflowGates).toMatch(/receiveEligible:\s*false/);
  });

  it('tracks the p02 oat-project-implement contract version', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );

    expect(readDeclaredVersion(content)).toBe('2.3.34');
  });

  it('allows model invocation of oat-project-implement only when the user asked', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );

    expect(content).toMatch(/^disable-model-invocation:\s*false$/m);
    expect(content).toMatch(/user explicitly asks to implement/i);
    expect(content).toMatch(
      /Do NOT auto-invoke just because plan\.md is ready/,
    );
  });

  it('requires classified resolver calls and effective terminal reviewer notices before launch', async () => {
    const skill = await readRawRepoFile(implementSkillPath);
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const workflowDocs = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/dispatch-ceiling.md',
    );
    const configurationDocs = await readRepoFile(
      'apps/oat-docs/docs/reference/configuration.md',
    );

    expect(skill).toMatch(
      /structured\s+(?:resolver\s+)?notices[\s\S]{0,220}before[\s\S]{0,120}(?:implementation|reviewer) launch/i,
    );
    expect(dispatch).toMatch(
      /--provider codex[\s\S]{0,500}--candidate-model[\s\S]{0,300}--task-class[\s\S]{0,220}--task-effort/i,
    );
    expect(dispatch).toMatch(
      /--provider claude[\s\S]{0,500}--candidate-model[\s\S]{0,300}--task-class/i,
    );
    expect(dispatch).toMatch(
      /--provider cursor[\s\S]{0,500}--candidate-model[\s\S]{0,300}--task-class/i,
    );
    expect(dispatch).toMatch(
      /dispatchReport\.notices[\s\S]{0,260}(?:display|render|surface)[\s\S]{0,180}before[\s\S]{0,120}launch/i,
    );

    expect(phase).toMatch(
      /Phase Scope:[\s\S]{0,2200}task_class:[\s\S]{0,300}classification_source:[\s\S]{0,300}classification_rationale:/i,
    );
    expect(phase).toMatch(
      /effective\s+(?:resolved\s+)?target[\s\S]{0,260}recommendationVersion|recommendationVersion[\s\S]{0,260}effective\s+(?:resolved\s+)?target/i,
    );
    const reviewResolver = phase.slice(
      phase.indexOf('### Per-Phase Review'),
      phase.indexOf('#### Bounded Fix and Re-Review Loop'),
    );
    expect(reviewResolver).not.toContain('--task-class');
    expect(reviewResolver).not.toContain('--task-effort');

    for (const [name, content] of [
      ['workflow', workflowDocs],
      ['configuration', configurationDocs],
    ] as const) {
      expect(content, `${name} Fable access boundary`).toMatch(
        /Fable[\s\S]{0,260}model access/i,
      );
      expect(content, `${name} retention responsibility`).toMatch(
        /organization[\s\S]{0,260}(?:applicable )?retention policy/i,
      );
      expect(content, `${name} no inferred eligibility`).toMatch(
        /OAT (?:does not|cannot) determine[\s\S]{0,180}(?:access|eligibility)/i,
      );
    }
    const recommendation = JSON.parse(
      await readRawRepoFile(
        'packages/cli/config/dispatch-matrix-recommendation.json',
      ),
    ) as {
      providers: Record<string, Record<string, { candidates: unknown[] }>>;
    };
    const countCandidates = (provider: string) =>
      Object.values(recommendation.providers[provider] ?? {}).reduce(
        (total, cell) => total + cell.candidates.length,
        0,
      );
    expect(configurationDocs).toMatch(
      new RegExp(`${countCandidates('codex')} Codex model/effort combinations`),
    );
    expect(configurationDocs).toMatch(
      new RegExp(`${countCandidates('cursor')} Cursor candidates`),
    );
    expect(configurationDocs).toMatch(
      new RegExp(
        `${CURSOR_MODEL_PIN_MAPPINGS.filter((mapping) => mapping.catalogue).length} flat IDs`,
      ),
    );
    expect(configurationDocs).toContain('`opus-5-5`');
    expect(configurationDocs).not.toMatch(/`opus-5`|`opus-4-8`/);
    expect(workflowDocs).toMatch(
      /structured notices[\s\S]{0,260}effective target/i,
    );
  });

  it('preserves provenance across implementation-owned Reviews ledger writes', async () => {
    const phaseExecution = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const contract = phaseExecution.slice(
      phaseExecution.indexOf('#### Reviews Ledger Mutation Contract'),
      phaseExecution.indexOf('### Parallel Group Execution'),
    );
    const normalizedContract = contract.replace(/\s+/g, ' ');

    expect(normalizedContract).toContain(
      'directly dispositions a `## Reviews` event or re-points its artifact',
    );
    expect(normalizedContract).toContain(
      'every checkpoint, final-review, gate-receive, and closeout path',
    );
    expect(normalizedContract).toContain(
      'resolve `Scope`, `Type`, `Status`, `Date`, `Artifact`, `Reviewed Head`, `Invocation`, and `Gate Target` by header name',
    );
    expect(normalizedContract).toMatch(
      /legacy five-column table.*append the provenance columns \(`Reviewed Head`, `Invocation`, and `Gate Target`\).*pad every existing row with `-`/,
    );
    expect(normalizedContract).toContain(
      'Preserve every unknown column in its original position',
    );
    expect(normalizedContract).toContain(
      'preserve every existing known value unless the current operation explicitly advances that cell',
    );
    expect(normalizedContract).toContain(
      'Never truncate a row to five, eight, or any other assumed width.',
    );
    expect(normalizedContract).toContain(
      'accept `oat_review_head_sha` only as a full 40-character hexadecimal commit SHA',
    );
    expect(normalizedContract).toContain('preserve `oat_review_invocation`');
    expect(normalizedContract).toContain(
      'preserve `oat_gate_target` only for a gate invocation',
    );
    expect(normalizedContract).toMatch(
      /archive re-point.*preserve existing provenance and unknown cells/,
    );
  });

  it('routes implementation phases through bounded progressive disclosure', async () => {
    const entry = await readRawRepoFile(implementSkillPath);

    // Raised from 225 for the project-log write-timing invariant, which
    // governs every append point listed in the entry and so cannot move to a
    // reference. Raised again from 232 for the direct-implementation record
    // rule, which governs the case where the root does not dispatch and so
    // never loads the dispatch reference. Raised again from 234 for the
    // synced-arrival materialization guard. Raised again from 245 for the
    // `metadata.version` migration, which moves the frontmatter version under a
    // `metadata:` key and so costs every bundled skill exactly one line.
    // Raised again from 246 for root-judgment logging, which joins the
    // append points the entry lists for the same reason. Raised again from
    // 251 for the freestyle stop, which must run in Step 0 before the route
    // table loads dispatch preflight (a route that can write `state.md`), so
    // it cannot live in a reference. Raised again from 266 for the read-only
    // mode read that lets that stop run before the synced pull, which can
    // commit. Raised again from 278 for that read's failure handling: an
    // `ls-remote --exit-code` status split so a failed lookup or an unreadable
    // ref mode stops before the pull, and a repository-root `cd` so the
    // repo-relative active project resolves from a subdirectory. The
    // structural assertions below still enforce that step bodies stay out of
    // the entry.
    expect(entry.split('\n').length).toBeLessThanOrEqual(296);
    for (const path of implementReferencePaths) {
      expect(entry).toContain(`references/${path}`);
    }
    expect(entry).toContain('Never preload a later route');
    expect(entry).toContain(
      'Reviewers receive only the bounded review scope, commit range, allowed files',
    );
    expect(entry).not.toContain('### Step 5: Per-Phase Execution');
    expect(entry).not.toContain('### Step 13: Trigger Final Review');
  });

  it('detects smoke bootstrap mode from the resolved base before worktree creation', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-worktree-bootstrap-auto/SKILL.md',
    );
    const detectionIndex = content.indexOf(
      'git -C "$REPO_ROOT" ls-tree "$RESOLVED_BASE_SHA" -- ".oat/smoke-bootstrap.json"',
    );
    const creationIndex = content.indexOf(
      '### Step 2: Create or Reuse Worktree',
    );

    expect(readDeclaredVersion(content)).toBe('1.6.4');
    expect(detectionIndex).toBeGreaterThanOrEqual(0);
    expect(creationIndex).toBeGreaterThan(detectionIndex);
    expect(content).toContain('BOOTSTRAP_MODE=normal');
    expect(content).toContain('BOOTSTRAP_MODE=smoke');
    expect(content).toContain('bootstrap_mode: normal | smoke');
  });

  it('keeps smoke bootstrap creation hook-scoped and delegates containment to safe init', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-worktree-bootstrap-auto/SKILL.md',
    );
    const creation = content.slice(
      content.indexOf('### Step 2: Create or Reuse Worktree'),
      content.indexOf(
        '### Step 2.5: Propagate Local-Only Config + Local Paths',
      ),
    );

    expect(creation).toContain(
      'git -c core.hooksPath=/dev/null -C "$REPO_ROOT" worktree add',
    );
    expect(creation).toMatch(/invocation-scoped/i);
    expect(creation).not.toMatch(/^\s*git config .*core\.hooksPath/m);
    expect(creation).toContain(
      'git -C "$TARGET_PATH" ls-files --error-unmatch -- ".oat/smoke-bootstrap.json"',
    );
    expect(creation).toContain(
      'node "$TARGET_PATH/tools/smoke/runner/journal.mjs" register',
    );
    expect(creation.indexOf('journal.mjs" register')).toBeLessThan(
      creation.indexOf('On failure: return structured error'),
    );
    expect(content).toContain(
      'Prefer an explicit worktree bootstrap command when the repository declares',
    );
    expect(content).toContain('If no command exists, derive the minimum safe');
    expect(content).toContain('Never assume Node.js, pnpm, a dependency store');
    expect(content).toContain(
      'Source smoke preflight already owns dependency, build, and repository-wide test',
    );
    expect(content).toContain('`bash scripts/worktree/init.sh`, not');
    expect(content).toContain('`pnpm run worktree:init`');
    expect(content).toContain(
      '(cd "$TARGET_PATH" && bash scripts/worktree/init.sh)',
    );
    expect(content).toMatch(
      /invoking\s+the child script by absolute path while the shell remains in the outer/u,
    );
    expect(content).not.toContain('source-commit-bound dependency');
  });

  it('keeps smoke bootstrap closed to local and provider sync side effects', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-worktree-bootstrap-auto/SKILL.md',
    );
    const propagation = content.slice(
      content.indexOf(
        '### Step 2.5: Propagate Local-Only Config + Local Paths',
      ),
      content.indexOf('### Step 2.7: Verify Resolved Base in Worktree HEAD'),
    );
    const smokePropagation = propagation.slice(
      0,
      propagation.indexOf('**Normal mode:**'),
    );
    const baseline = content.slice(
      content.indexOf('### Step 3: Run Baseline Checks'),
      content.indexOf('Check behavior per baseline policy:'),
    );
    const smokeBaseline = baseline.slice(baseline.indexOf('**Smoke mode:**'));
    const providerSync = content.slice(
      content.indexOf('### Step 4: Create Provider Directories and Sync'),
      content.indexOf('### Step 5: Return Structured Status'),
    );
    const smokeProviderSync = providerSync.slice(
      0,
      providerSync.indexOf('**Normal mode:**'),
    );

    expect(propagation).toMatch(
      /smoke mode[\s\S]{0,260}skip[\s\S]{0,160}config propagation[\s\S]{0,160}`oat local sync`/i,
    );
    expect(smokePropagation).not.toMatch(/^\s*(?:cp|oat local sync)\s/m);
    expect(providerSync).toMatch(
      /smoke mode[\s\S]{0,320}skip[\s\S]{0,240}provider[- ]director[\s\S]{0,240}all-scope sync[\s\S]{0,240}staging[\s\S]{0,160}sync commit/i,
    );
    expect(smokeProviderSync).not.toMatch(
      /^\s*(?:mkdir|oat sync|git add|git commit)\s/m,
    );
    expect(smokeBaseline).not.toMatch(/^\s*oat\s/m);
    expect(smokeBaseline).not.toMatch(
      /^\s*(?:pnpm|npm|yarn|bun)\s+(?:install|run build|test)\b/m,
    );
    expect(content).toMatch(/never run\s+PATH-resolved `oat` in smoke mode/i);
    expect(content).toMatch(
      /missing,\s*unsafe,\s*or malformed smoke marker[\s\S]{0,320}(?:always )?fatal/i,
    );
    expect(content).toMatch(
      /safe-init failure[\s\S]{0,320}fatal[\s\S]{0,240}(?:both policies|`allow-failing`)/i,
    );
    for (const skippedOperation of [
      'local_config_propagation',
      'local_paths_sync',
      'provider_directory_creation',
      'provider_sync',
      'sync_staging',
      'sync_commit',
    ]) {
      expect(content, `structured smoke skip ${skippedOperation}`).toContain(
        `${skippedOperation}: true | false`,
      );
    }
  });

  it('makes smoke readiness failures run-fatal without replacement', async () => {
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const bootstrap = await readRepoFile(
      '.agents/skills/oat-worktree-bootstrap-auto/SKILL.md',
    );

    expect(implement).toContain('known-invalid run abort');
    expect(implement).toMatch(
      /terminates\s+every accepted\s+handle[\s\S]{0,220}never authorizes[\s\S]{0,120}replacement[\s\S]{0,80}sequential degradation/i,
    );
    expect(implement).toMatch(/sequential\s+degradation is forbidden/i);
    expect(implement).toMatch(
      /never\s+authorizes fallback,\s+replacement,\s+or sequential degradation/i,
    );
    expect(bootstrap).toContain('reason: smoke-readiness-failed');
    expect(bootstrap).toMatch(
      /must not install dependencies, build the repository, run\s+repository-wide tests/i,
    );
  });

  it('keeps manual worktree setup repository-defined', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-worktree-bootstrap/SKILL.md',
    );

    expect(readDeclaredVersion(content)).toBe('1.3.2');
    expect(content).toContain(
      'Prefer an explicit worktree bootstrap command when the repository declares',
    );
    expect(content).toContain('If no command exists, derive the minimum safe');
    expect(content).toContain('do not assume Node.js, pnpm');
    expect(content).not.toMatch(/^\s*pnpm\s/m);
  });

  it('makes native Codex dispatch and launcher-owned provenance authoritative', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const dispatchReference = await readRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const combined = `${content}\n${dispatchReference}`;

    expect(readDeclaredVersion(content)).toBe('2.3.34');
    expect(dispatchReference).toContain(
      '${IMPLEMENTER_AGENT_PROVIDER_ROOT}/agents/oat-phase-implementer.md',
    );
    expect(dispatchReference).toContain(
      '${REVIEWER_AGENT_PROVIDER_ROOT}/agents/oat-reviewer.md',
    );

    expect(combined).toMatch(
      /resolver-returned Codex variant[\s\S]{0,240}first[\s\S]{0,160}native[\s\S]{0,80}`agent_type`/i,
    );
    expect(combined).toMatch(
      /spawn acceptance[\s\S]{0,180}launcher payload[\s\S]{0,180}configured invocation evidence/i,
    );
    expect(combined).toMatch(
      /For every phase-implementer, optional nested, fix, and review launch,[\s\S]{0,120}record\s+`target`,[\s\S]{0,100}`model_axis`, and `effort_axis` from resolver output and the actual launcher\s+payload after payload construction/i,
    );
    expect(combined).toMatch(
      /missing (?:runtime )?telemetry[\s\S]{0,160}(?:missing )?(?:agent )?self-report[\s\S]{0,200}not[\s\S]{0,100}(?:role )?unavailability/i,
    );
    expect(combined).toMatch(
      /self-report[\s\S]{0,180}(?:cannot|must not)[\s\S]{0,180}(?:populate|overwrite)[\s\S]{0,260}launcher-owned/i,
    );
    expect(combined).toMatch(
      /native role-selection rejection[\s\S]{0,500}explicit[\s\S]{0,220}`agent_type`[\s\S]{0,220}before[\s\S]{0,120}(?:child|agent)[\s\S]{0,80}start/i,
    );
    expect(combined).toMatch(
      /fresh\s+(?:pinned\s+)?(?:Codex\s+)?child[\s\S]{0,260}only after[\s\S]{0,240}native role-selection\s+rejection/i,
    );
    expect(combined).toMatch(
      /accepted child[\s\S]{0,220}`BLOCKED`[\s\S]{0,260}(?:cannot|must not)[\s\S]{0,180}(?:fallback|fresh child)/i,
    );
    expect(combined).toMatch(/launcher-selected\/config-declared/i);
  });

  it('records each launch in the run record and describes no dispatch-record persistence', async () => {
    const paths = [
      '.agents/skills/oat-dispatch-subagents/SKILL.md',
      '.agents/skills/oat-project-dispatch-subagents/SKILL.md',
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
      '.agents/skills/oat-project-review-provide/SKILL.md',
      '.agents/skills/oat-project-review-provide-remote/SKILL.md',
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    ];
    const contracts = await Promise.all(paths.map(readRepoFile));
    const central = `${contracts[0]}\n${contracts[1]}`;

    // The launch-control rules survive: construct and redact before the native
    // call, one attested pre-start rejection may be approximated once, exact
    // controls are preserved, and no terminal condition authorizes fallback.
    expect(central).toMatch(
      /construct[^]{0,180}redact[^]{0,220}before[^]{0,100}native (?:host )?(?:call|launch)/i,
    );
    expect(central).toMatch(
      /exact[^]{0,200}model[^]{0,120}effort[^]{0,120}route[^]{0,140}authority/i,
    );
    expect(central).toMatch(
      /one[^]{0,100}(?:fallback|approximation)[^]{0,240}provesNoChildStarted: *true|provesNoChildStarted: *true[^]{0,120}one[^]{0,100}(?:fallback|approximation)/i,
    );
    expect(central).toMatch(
      /timeout[^]{0,100}`BLOCKED`[^]{0,100}refusal[^]{0,120}runtime mismatch[^]{0,160}(?:never|do not)[^]{0,100}(?:fallback|replacement)/i,
    );

    // `oat project dispatch record` is validate-only
    // (DR-260927-dispatch-record-validates): every contract routes the required
    // evidence to the run record, none describes a persisted per-dispatch file
    // or a `--project` invocation, and none instructs the caller to run the
    // recorder after every launch.
    for (const [index, contract] of contracts.entries()) {
      // Implement and the dispatch engines own implementation.md; the review
      // rails cannot persist it, so they record the launch in the review artifact.
      expect(contract, paths[index]).toMatch(
        index < 3 ? /run record/i : /writes? no launch record/i,
      );
      expect(contract, paths[index]).not.toMatch(/per-dispatch\s+file/i);
      expect(contract, paths[index]).not.toMatch(
        /optional\s+and\s+off\s+by\s+default/i,
      );
      expect(contract, paths[index]).not.toMatch(
        /dispatch record[^\n]*\\\n\s*--project/,
      );
      expect(contract, paths[index]).not.toMatch(
        /dispatch journal|<project>\/dispatch\//i,
      );
      expect(contract, paths[index]).not.toMatch(
        /immediately after[^]{0,200}run `oat project dispatch record/i,
      );
      expect(contract, paths[index]).not.toMatch(
        /persist native dispatch lineage/i,
      );
    }
  });

  it('forbids replacement launches after reviewer acceptance', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );

    expect(readDeclaredVersion(content)).toBe('2.3.34');
    expect(content).toMatch(
      /accepted native reviewer[\s\S]{0,260}(?:poll|nudge|continue)[\s\S]{0,180}existing handle/i,
    );
    expect(content).toMatch(
      /terminal timeout[\s\S]{0,180}(?:stop|escalate)[\s\S]{0,180}without another launch/i,
    );
    expect(content).toContain('A new launch is eligible only when');
    expect(content).toMatch(/explicit pre-start rejection/i);
    expect(content).not.toMatch(
      /accepted native reviewer[\s\S]{0,220}retry the same already-selected native `agent_type` route/i,
    );
  });

  it('keeps project review dispatch native-first and launcher-owned', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );

    expect(readDeclaredVersion(content)).toBe('1.5.23');
    expect(content).toMatch(
      /resolver-returned Codex variant[\s\S]{0,260}first[\s\S]{0,180}native[\s\S]{0,100}`agent_type`/i,
    );
    expect(content).toMatch(
      /native role-selection rejection[\s\S]{0,520}explicit[\s\S]{0,220}`agent_type`[\s\S]{0,220}before[\s\S]{0,120}(?:child|reviewer)[\s\S]{0,100}start/i,
    );
    expect(content).toMatch(
      /launcher-owned\s+`target`, `model_axis`, and `effort_axis`[\s\S]{0,320}(?:immutable|must not)[\s\S]{0,240}self-report/i,
    );
    expect(content).toMatch(/launcher-selected\/config-declared/i);
    expect(content).toMatch(
      /accepted reviewer[\s\S]{0,140}`BLOCKED`[\s\S]{0,220}(?:blocks|blocking)[\s\S]{0,140}review/i,
    );
    expect(content).toMatch(
      /`BLOCKED`[\s\S]{0,260}(?:does not|cannot|must not)[\s\S]{0,120}(?:invoke|trigger)[\s\S]{0,100}fallback/i,
    );
    expect(content).toMatch(
      /(?:absent|no) findings[\s\S]{0,220}(?:cannot|must not)[\s\S]{0,180}(?:parse|interpret|treat)[\s\S]{0,120}pass|(?:cannot|must not)[\s\S]{0,180}(?:parse|interpret|treat)[\s\S]{0,120}pass[\s\S]{0,220}(?:absent|no) findings/i,
    );
  });

  it('blocks accepted reviewer BLOCKED terminals without invoking fallback', async () => {
    const phaseAgent = await readRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const phaseReview = implement.slice(
      implement.indexOf('### Per-Phase Review'),
      implement.indexOf('### Optional External Phase Review Gate'),
    );
    const finalReview = implement.slice(
      implement.indexOf('### Step 13: Trigger Final Review'),
      implement.indexOf('### Step 14: Gate Execution'),
    );

    expect(phaseAgent).toMatch(
      /Accepted terminal\s+results[\s\S]{0,160}`BLOCKED`[\s\S]{0,180}never trigger fallback/i,
    );
    expect(phaseReview).toMatch(
      /interruption, `BLOCKED`, or contract refusal is the review outcome/i,
    );
    expect(phaseReview).toMatch(
      /never a\s+reason to replace an accepted reviewer/i,
    );
    for (const [name, content] of [['final reviewer', finalReview]] as const) {
      expect(content, `${name} BLOCKED gate`).toMatch(
        /accepted reviewer[\s\S]{0,100}`BLOCKED`[\s\S]{0,180}(?:blocks|must block)[\s\S]{0,120}review/i,
      );
      expect(content, `${name} no fallback`).toMatch(
        /`BLOCKED`[\s\S]{0,240}(?:does not|cannot|must not)[\s\S]{0,100}(?:invoke|trigger)[\s\S]{0,80}fallback/i,
      );
      expect(content, `${name} no absent-findings pass`).toMatch(
        /(?:absent|no) findings[\s\S]{0,200}(?:cannot|must not)[\s\S]{0,160}(?:parse|interpret|treat)[\s\S]{0,100}pass|(?:cannot|must not)[\s\S]{0,160}(?:parse|interpret|treat)[\s\S]{0,100}pass[\s\S]{0,200}(?:absent|no) findings/i,
      );
    }
  });

  it('documents accepted reviewer BLOCKED outcomes as fail-closed', async () => {
    const reviews = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/reviews/index.md',
    );

    expect(reviews).toMatch(
      /accepted reviewer[\s\S]{0,100}`BLOCKED`[\s\S]{0,140}blocks the relevant review/i,
    );
    expect(reviews).toMatch(
      /`BLOCKED`[\s\S]{0,180}(?:cannot|must not)[\s\S]{0,100}(?:trigger|invoke)[\s\S]{0,80}(?:pinned )?fallback/i,
    );
    expect(reviews).toMatch(
      /absent findings[\s\S]{0,160}(?:cannot|must not)[\s\S]{0,100}(?:interpret|treat|parse)[\s\S]{0,80}pass/i,
    );
    expect(reviews).toMatch(
      /generic fallback[\s\S]{0,120}(?:does not|cannot|must not)[\s\S]{0,100}override[\s\S]{0,120}managed exact-target\s+rules/i,
    );
    expect(reviews).toMatch(
      /managed reviewer[\s\S]{0,140}cannot be launched exactly[\s\S]{0,100}blocks the review/i,
    );
  });

  it('defines one fail-closed managed dispatch contract for every plan writer', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );

    expect(readDeclaredVersion(shared)).toBe('1.2.46');
    expect(shared).toContain(
      '${WORKFLOWS_AGENT_PROVIDER_ROOT}/agents/oat-reviewer.md',
    );
    expect(shared).toMatch(
      /\$\{SKILL_DIR\}\/\.\.\/\.\.[\s\S]{0,160}\$\{HOME\}\/\.agents[\s\S]{0,160}<repo-root>\/\.agents/,
    );
    expect(shared).toMatch(/Managed Dispatch Readiness and Review Contract/);
    expect(shared).toMatch(/active-provider[\s\S]*unresolved/i);
    expect(shared).toMatch(/re-run the[\s\S]{0,40}resolver/i);
    expect(shared).toMatch(
      /complete\s+(?:recommended\s+defaults|bundled\s+recommendation)/i,
    );
    expect(shared).toContain('exact registered');
    expect(shared).toContain('native `agent_type`');
    expect(shared).toMatch(/fresh Codex child/i);
    expect(shared).toMatch(
      /explicit\s+model.*reasoning\s+effort.*canonical\s+role\s+instructions/is,
    );
    expect(shared).toMatch(/must not require.*restart.*hot reload/i);
    expect(shared).toMatch(/never.*managed base role/i);

    for (const skillName of [
      'oat-project-plan',
      'oat-project-quick-start',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(content, `${skillName} shared contract`).toMatch(
        /Managed\s+Dispatch\s+Readiness\s+and\s+Review\s+Contract/,
      );
      expect(content, `${skillName} reviewer resolver`).toMatch(
        /--role reviewer.*--preflight.*--json/,
      );
      expect(content, `${skillName} rerun`).toMatch(/re-run the resolver/i);
    }
  });

  it('resolves artifact formatting once during plan authoring', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );

    expect(readDeclaredVersion(shared)).toBe('1.2.46');
    expect(shared).toMatch(/Planning-Time Artifact Formatting Contract/);
    expect(shared).toMatch(
      /applicable[\s\S]{0,120}`AGENTS\.md`[\s\S]{0,40}`CLAUDE\.md`[\s\S]{0,160}relevant package\s+manifests/i,
    );
    expect(shared).toMatch(
      /distinguish write\/fix commands from check-only commands/i,
    );
    expect(shared).toMatch(
      /file-scoped invocation[\s\S]{0,140}only[\s\S]{0,100}(?:create|edit)/i,
    );
    expect(shared).toMatch(
      /bake the concrete repository command[\s\S]{0,140}`Format`[\s\S]{0,180}every task[\s\S]{0,120}(?:creates|edits) artifacts/i,
    );
    expect(shared).toMatch(
      /runtime discovery is fallback-only[\s\S]{0,120}(?:absent|unusable)/i,
    );
    expect(shared).toContain(
      'no format command discovered in repo instructions; skipping',
    );
    expect(shared).toMatch(
      /warn once[\s\S]{0,120}no format command discovered in repo instructions; skipping[\s\S]{0,120}continue without formatting/i,
    );
    expect(shared).toMatch(/never infer or hardcode a formatter executable/i);
  });

  it('keeps the complete artifact hygiene block equivalent at every runtime boundary', async () => {
    const runtimeSurfaces = [
      ['.agents/agents/oat-phase-implementer.md', '1.1.12'],
      ['.agents/agents/oat-reviewer.md', '1.2.17'],
      ['.agents/skills/oat-project-review-provide/SKILL.md', '1.5.23'],
      ['.agents/skills/oat-project-review-receive/SKILL.md', '1.6.21'],
      ['.agents/skills/oat-project-summary/SKILL.md', '1.5.12'],
      ['.agents/skills/oat-project-document/SKILL.md', '1.8.20'],
      ['.agents/skills/oat-project-pr-final/SKILL.md', '1.6.23'],
      ['.agents/skills/oat-project-quick-start/SKILL.md', '2.3.31'],
    ] as const;

    for (const [path, expectedVersion] of runtimeSurfaces) {
      const content = await readRepoFile(path);
      expect(content, `${path} diagnostic lead-in`).toContain(
        'Artifact hygiene contract:',
      );
      expect(
        extractArtifactHygieneContract(content),
        `${path} complete hygiene block`,
      ).toBe(artifactHygieneContract);
      expect(readDeclaredVersion(content), path).toBe(expectedVersion);
    }

    const phaseImplementer = await readRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    expect(phaseImplementer).toMatch(
      /applicable gate set[\s\S]{0,120}produced\s+diff[\s\S]{0,120}including artifact writes/i,
    );

    for (const surfacePath of runtimeSurfaces
      .slice(1)
      .map(([entryPath]) => entryPath)) {
      const content = await readRepoFile(surfacePath);
      expect(content, `${surfacePath} relevant changed-file checks`).toMatch(
        /only repository checks relevant to the files\s+changed/i,
      );
      expect(content, `${surfacePath} no unrelated full suites`).toMatch(
        /does not imply unrelated full\s+test suites/i,
      );
    }
  });

  it('requires complete dispatch-ladder adoption in an explicit ownership scope', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );

    expect(shared).toMatch(/Complete Dispatch Ladder Adoption Contract/);
    expect(shared).toContain('ladderCompleteness.complete');
    expect(shared).toContain('ladderCompleteness.missingCells');
    expect(shared).toMatch(/unresolvedReason` is `ladder` or `both`/);
    expect(shared).toMatch(
      /Codex[\s\S]{0,500}Luna\/low[\s\S]{0,120}Luna\/medium[\s\S]{0,120}Luna\/high[\s\S]{0,500}Luna\/max[\s\S]{0,500}gpt-6\.2-sol\/xhigh[\s\S]{0,120}gpt-6\.2-astra\/high[\s\S]{0,120}gpt-6\.2-astra\/xhigh/i,
    );
    expect(shared).toMatch(
      /Claude[\s\S]{0,500}haiku[\s\S]{0,200}claude-sonnet-5[\s\S]{0,200}claude-opus-5-5[\s\S]{0,200}claude-fable-5-2/i,
    );
    for (const cursorTarget of [
      'composer-2.5',
      'gpt-5.6-terra-high',
      'gemini-4-hydrogen-medium',
      'gemini-4-neon-high',
      'cursor-grok-4.6-medium',
      'claude-opus-5-5-high',
      'claude-fable-5-2-high',
    ]) {
      expect(
        shared,
        `complete Cursor recommendation ${cursorTarget}`,
      ).toContain(cursorTarget);
    }
    for (const scopeFlag of ['--shared', '--local', '--user']) {
      expect(shared, `explicit ownership scope ${scopeFlag}`).toContain(
        `oat config adopt dispatch-matrix ${scopeFlag} --keep-existing`,
      );
    }
    expect(shared).toMatch(
      /ask[\s\S]{0,240}(?:owning|ownership) scope[\s\S]{0,320}before[\s\S]{0,120}(?:write|adopt)/i,
    );
    expect(shared).toMatch(
      /adoption preserves explicit[\s\S]{0,260}re-run[\s\S]{0,260}(?:incomplete|missing)[\s\S]{0,180}(?:block|not implementation-ready)/i,
    );
    expect(shared).toMatch(
      /non-interactive[\s\S]{0,300}(?:incomplete|missing) (?:ladder|effective cells)[\s\S]{0,220}(?:block|not implementation-ready)/i,
    );
    expect(shared).toMatch(
      /project-specific[\s\S]{0,120}(?:active )?(?:policy|ceiling)[\s\S]{0,220}(?:must not|do not|never)[\s\S]{0,120}(?:user|~\/\.oat)/i,
    );
  });

  it('uses the merged effective config before offering dispatch-ladder adoption', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const adoptionContract = shared.slice(
      shared.indexOf('### Complete Dispatch Ladder Adoption Contract'),
      shared.indexOf('### Reviewer Ceiling Contract'),
    );

    expect(shared).toMatch(
      /dispatch-ceiling resolve --provider "\$ACTIVE_PROVIDER" --role reviewer --preflight --json/,
    );
    expect(adoptionContract).toMatch(
      /reviewer resolver\s+envelope[\s\S]{0,180}effective configuration[\s\S]{0,120}resolution boundary/i,
    );
    expect(adoptionContract).toMatch(
      /do not inspect or merge raw\s+config surfaces/i,
    );
    expect(adoptionContract).toMatch(
      /`unresolvedReason` is `policy`[\s\S]{0,180}ladder adoption separate/i,
    );
    expect(adoptionContract).toMatch(
      /`ladderCompleteness\.complete` is `true`[\s\S]{0,120}skip adoption/i,
    );
    expect(adoptionContract).toMatch(
      /when adoption is required[\s\S]{0,200}bundled recommendation/i,
    );
    expect(readDeclaredVersion(shared)).toBe('1.2.46');
  });

  it('auto-selects an existing dispatch-ladder scope only under explicit autonomy', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const autonomous = await readRepoFile(
      '.agents/skills/oat-project-autonomous/SKILL.md',
    );
    const gateInventory = await readRepoFile(
      '.agents/skills/oat-project-autonomous/references/gate-inventory.md',
    );

    expect(shared).not.toContain('oat config list --json');
    expect(shared).toMatch(
      /fixed order: user config\s+`~\/\.oat\/config\.json`, repo-local config `\.oat\/config\.local\.json`, then shared\s+config/i,
    );
    expect(shared).toMatch(
      /do not ask which scope to use[\s\S]{0,100}do\s+not reorder candidates/i,
    );
    expect(shared).toMatch(
      /OAT_AUTONOMOUS=1[\s\S]{0,1000}user config[\s\S]{0,180}repo-local[\s\S]{0,500}shared/i,
    );
    expect(shared).toMatch(
      /adoption-compatible[\s\S]{0,400}provider-level scalar[\s\S]{0,240}higher precedence[\s\S]{0,500}before any write/i,
    );
    expect(shared).toMatch(
      /explicit matrix cells remain[\s\S]{0,180}provenance does not choose the persistence scope/i,
    );
    expect(shared).toMatch(
      /run exactly one matching adoption command[\s\S]{0,320}re-run the reviewer\s+preflight resolver/i,
    );
    expect(shared).toMatch(
      /non-interactive mode without `OAT_AUTONOMOUS=1`[\s\S]{0,180}blocks?/i,
    );
    expect(autonomous).toMatch(
      /fixed order[\s\S]{0,100}user config[\s\S]{0,100}repo-local config[\s\S]{0,100}authorized shared config[\s\S]{0,220}do not prompt[\s\S]{0,180}matrix-cell provenance/i,
    );
    expect(autonomous).toMatch(
      /before\s+writing[\s\S]{0,400}provider[\s-]+scalar[\s\S]{0,320}higher precedence[\s\S]{0,320}block without\s+mutation/i,
    );
    expect(autonomous).toMatch(
      /run exactly one\s+matching\s+`oat config adopt dispatch-matrix --keep-existing` command[\s\S]{0,120}re-run the reviewer\s+preflight/i,
    );
    for (const gateId of ['QS-08', 'PLAN-05', 'IMPORT-05']) {
      const row = gateInventory
        .split('\n')
        .find((line) => line.includes(`| ${gateId}`));
      expect(row, `${gateId} autonomous scope row`).toBeDefined();
      expect(row).toContain('Check existing user, local');
      expect(row).toContain('without prompting');
      expect(row).toContain('provenance-based reordering');
      expect(row).toContain('scalar-blocked');
      expect(row).toContain('stop before writing');
      expect(row).toContain('`auto-resolve`');
    }
  });

  it('adopts ladders and records named maximum ceilings in every planning path', async () => {
    const paths = [
      [
        'spec-driven',
        await readRepoFile('.agents/skills/oat-project-plan/SKILL.md'),
      ],
      [
        'quick-start',
        await readRepoFile('.agents/skills/oat-project-quick-start/SKILL.md'),
      ],
      [
        'import-plan',
        await readRepoFile('.agents/skills/oat-project-import-plan/SKILL.md'),
      ],
    ] as const;

    for (const [name, content] of paths) {
      expect(content, `${name} shared adoption contract`).toMatch(
        /Complete Dispatch Ladder Adoption Contract/,
      );
      expect(content, `${name} explicit scope adoption`).toMatch(
        /oat config adopt dispatch-matrix[\s\S]{0,160}(?:--shared|--local|--user) --keep-existing/,
      );
      expect(content, `${name} named maximum`).toMatch(
        /named (?:tier|ceiling)[\s\S]{0,220}(?:maximum|max)[\s\S]{0,220}(?:lower|beneath|at or below)/i,
      );
      expect(content, `${name} project-state persistence`).toMatch(
        /oat_dispatch_policy:[\s\S]{0,140}mode:\s*managed[\s\S]{0,140}policy:\s*(?:economy|balanced|high|frontier)/i,
      );
      expect(
        content,
        `${name} no exact provider pin in project policy`,
      ).not.toMatch(/oat_dispatch_policy:[\s\S]{0,220}providers:/i);
      expect(content, `${name} no user policy leakage`).toMatch(
        /(?:project-specific|active project)[\s\S]{0,160}(?:policy|ceiling)[\s\S]{0,220}(?:must not|do not|never)[\s\S]{0,120}(?:user|~\/\.oat)/i,
      );
      expect(content, `${name} incomplete ladder blocks readiness`).toMatch(
        /(?:incomplete|missing) ladder[\s\S]{0,260}(?:block|not .*ready|do not .*ready)/i,
      );
    }

    expect(paths[2][1]).toMatch(
      /provider-plan-via-import[\s\S]{0,600}(?:same|inherits)[\s\S]{0,220}(?:adoption|ceiling)/i,
    );
  });

  it('treats project and phase tiers as candidate maxima rather than exact family preferences', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const template = await readRepoFile('.oat/templates/plan.md');
    const dispatchProfile = shared.slice(
      shared.indexOf('### Dispatch Profile Overrides'),
      shared.indexOf('### Stable Task IDs'),
    );

    expect(dispatchProfile).toContain('| Phase | Named ceiling');
    expect(dispatchProfile).toContain(
      'economy\\|balanced\\|high\\|frontier\\|auto',
    );
    expect(dispatchProfile).toMatch(
      /maximum[\s\S]{0,220}(?:not|never)[\s\S]{0,180}(?:exact model|model-family|effort)/i,
    );
    expect(dispatchProfile).toMatch(
      /High[\s\S]{0,240}(?:Economy|economy)[\s\S]{0,120}(?:Balanced|balanced)[\s\S]{0,120}(?:High|high)[\s\S]{0,160}(?:available|eligible)/,
    );
    expect(dispatchProfile).not.toContain('Claude model');
    expect(dispatchProfile).not.toContain('Codex effort');

    for (const content of [dispatchProfile, template]) {
      expect(content).toContain('| Phase | Named ceiling');
      expect(content).toContain('economy\\|balanced\\|high\\|frontier\\|auto');
      expect(content).not.toContain('Claude model / effort');
      expect(content).not.toContain('Codex model / effort');
    }
  });

  it('keeps reviewers at their configured ceiling and lifecycle gates target-neutral', async () => {
    const planWriting = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const reviewProvide = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );
    const artifactReview = planWriting.slice(
      planWriting.indexOf('## Managed Dispatch Readiness and Review Contract'),
      planWriting.indexOf('## Shared Phase-Review Setup Contract'),
    );
    const projectReview = reviewProvide.slice(
      reviewProvide.indexOf(
        '**Step 6.0: Resolve the managed reviewer target**',
      ),
      reviewProvide.indexOf('**Step 6a: Probe Subagent Availability**'),
    );

    for (const [name, content] of [
      ['artifact review', artifactReview],
      ['project review', projectReview],
    ] as const) {
      expect(content, `${name} reviewer ceiling`).toMatch(
        /reviewer[\s\S]{0,260}(?:final candidate|configured review ceiling|ceiling candidate)/i,
      );
      expect(content, `${name} reviewed lowering exception`).toMatch(
        /lower candidate[\s\S]{0,260}(?:separate|separately)[\s\S]{0,180}reviewed contract/i,
      );
      expect(content, `${name} no ephemeral candidate flags`).not.toMatch(
        /--candidate-(?:model|effort)/,
      );
      expect(content, `${name} Claude payload`).toContain(
        'providers.claude.dispatchArgs.model',
      );
      expect(content, `${name} Cursor payload`).toContain(
        'providers.cursor.dispatchArgs.variant',
      );
      expect(content, `${name} accepted-handle continuation`).toMatch(
        /(?:After acceptance|accepted reviewer)[\s\S]{0,220}(?:existing|same) (?:reviewer |child )?handle/i,
      );
      expect(content, `${name} terminal no replacement`).toMatch(
        /terminal timeout[\s\S]{0,180}(?:block|escalate)[\s\S]{0,180}(?:without another launch|cannot launch a replacement)/i,
      );
    }

    for (const skillName of [
      'oat-project-plan',
      'oat-project-quick-start',
      'oat-project-import-plan',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const gateSection = sliceFromLastGateExecutionHeading(content, skillName);
      expect(gateSection, `${skillName} lifecycle target neutrality`).toMatch(
        /must not (?:contain|include|add)[\s\S]{0,100}--target/i,
      );
    }
  });

  it('restores one direct phase implementer with optional nested dispatch', async () => {
    const agent = await readRepoFile('.agents/agents/oat-phase-implementer.md');
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );

    expect(readDeclaredVersion(agent)).toBe('1.1.12');
    expect(agent.match(/^description:\s*(.+)$/m)?.[1]).toMatch(
      /implements one plan phase end-to-end/i,
    );
    expect(agent.match(/^tools:\s*(.+)$/m)?.[1]).toContain('Task');
    expect(readDeclaredVersion(implement)).toBe('2.3.34');
    expect(agent).toMatch(
      /directly execute(?:s)? every task in dependency order/i,
    );
    expect(agent).toMatch(/one\s+verified\s+commit per task/i);
    expect(agent).toContain('between-task transition check');
    expect(agent).toMatch(
      /HEAD exactly equals\s+`phase_base_head`[\s\S]{0,300}Never\s+use ancestry from `expected_base_sha` as\s+a substitute/i,
    );
    expect(agent).toContain(
      'GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null oat internal commit-paths',
    );
    expect(agent).toContain('`--no-verify`');
    expect(agent).toContain('Phase-Wide Self-Review');
    expect(agent).toMatch(/Ordinary phase tasks are implemented directly/i);
    expect(agent).toMatch(/Nested dispatch is optional/i);
    expect(agent).toContain(
      '${PROJECT_DISPATCH_SKILLS_ROOT}/oat-project-dispatch-subagents/SKILL.md',
    );
    expect(agent).toContain(
      '${DISPATCH_SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md',
    );
    expect(agent).toMatch(
      /root[\s\S]{0,180}dispatches the independent phase reviewer/i,
    );
    expect(agent).toContain('`continuation_events`');
    expect(agent).toMatch(/do not invent a new\s+schema/i);

    const perPhase = implement.slice(
      implement.indexOf('### Step 5: Per-Phase Execution'),
      implement.indexOf('### Per-Phase Review'),
    );
    expect(perPhase).toContain('--ceiling-tier');
    expect(perPhase).toMatch(/one exact phase implementer target/i);
    expect(perPhase).toMatch(/Phase Scope:[\s\S]{0,800}phase_base_head:/i);
    expect(perPhase).toMatch(/Ordinary tasks do not require per-task workers/i);
    expect(perPhase).toMatch(/optional bounded child/i);
    expect(perPhase).toMatch(/exactly one append-only commit in plan\s+order/i);
  });

  it('requires tiered task prevention before every planned commit', async () => {
    const agent = await readRepoFile('.agents/agents/oat-phase-implementer.md');
    const taskExecution = agent.slice(
      agent.indexOf('### 2. Execute Tasks in Plan Order'),
      agent.indexOf('### 3. Phase-Wide Self-Review'),
    );

    expect(taskExecution).toMatch(
      /format[\s\S]{0,220}declared task verification[\s\S]{0,260}discoverable[\s\S]{0,120}proportionate[\s\S]{0,220}before commit/i,
    );
    expect(taskExecution).toMatch(
      /emitted output[\s\S]{0,160}build\/test configuration[\s\S]{0,220}scoped (?:build|test)[\s\S]{0,180}before commit/i,
    );
    expect(taskExecution).toMatch(
      /broad repository (?:tests|builds)[\s\S]{0,220}phase[\s\S]{0,180}disproportionate/i,
    );
    expect(taskExecution).toMatch(
      /prevention[\s\S]{0,160}(?:does not consume|without consuming)[\s\S]{0,160}recovery attempt/i,
    );
  });

  it('requires proportional changed-boundary review evidence with blocking and accepted controls', async () => {
    const reviewer = await readRepoFile('.agents/agents/oat-reviewer.md');
    const start = reviewer.indexOf(
      '### Step 3.5: Probe Changed Consequential Boundaries',
    );
    expect(start, 'changed-boundary contract is live').toBeGreaterThan(-1);
    const rule = reviewer
      .slice(start, reviewer.indexOf('### Step 4:', start))
      .replace(/\s+/g, ' ');
    const required = [
      /changed trust.*input.*size.*limit boundaries/i,
      /credible failure.*focused probe/i,
      /categorical result.*concrete execution limitation/i,
      /missing consequential evidence.*blocking finding/i,
      /independently.*inspect.*failing.*accepted controls/i,
      /exact commands.*artifact provenance.*limitation/i,
      /unsupported.*assertion.*insufficient/i,
      /docs-only.*no credible changed boundary.*no manufactured probe/i,
      /containment.*independence/i,
      /no.*new harness.*broad.*campaign/i,
    ];
    for (const clause of required) expect(rule, clause.source).toMatch(clause);
    // Positive shipped-contract keepers: missing evidence blocks;
    // independently inspected controls remain eligible despite execution limits.
    const outcomes = [
      ['Consequential guarantee, absent evidence', 'Blocking finding'],
      [
        'Inspected failing + accepted controls, reviewer cannot execute',
        'Eligible evidence',
      ],
      ['Unsupported implementer assertion', 'Blocking finding'],
      [
        'Docs-only, no credible changed boundary',
        'No manufactured probe obligation',
      ],
    ];
    for (const [scenario, outcome] of outcomes) {
      const row = rule
        .slice(rule.indexOf(`| ${scenario}`))
        .split('|')
        .slice(0, 4)
        .join('|');
      expect(row, scenario).toContain(outcome);
    }
    for (const path of [
      '.agents/skills/oat-project-review-provide/SKILL.md',
      '.agents/skills/oat-project-review-provide-remote/SKILL.md',
    ]) {
      const brief = (await readRepoFile(path)).replace(/\s+/g, ' ');
      expect(brief, path).toMatch(/changed.boundary.*probe/i);
      expect(brief, path).toMatch(/failing.*accepted controls/i);
      expect(brief, path).toMatch(/execution limitation/i);
      expect(brief, path).toMatch(
        /missing consequential evidence.*blocking finding/i,
      );
    }
    expect(reviewer.replace(/\s+/g, ' ')).toMatch(
      /Verification Commands[\s\S]*categorical outcomes.*limitations/i,
    );
    expect(reviewer).toMatch(/summary.*finding bodies.*results.*limitations/i);
  });

  it('discloses resolved autonomous recovery capacity and owning hard stops at kickoff', async () => {
    const autonomous = await readRepoFile(
      '.agents/skills/oat-project-autonomous/SKILL.md',
    );
    const start = autonomous.indexOf(
      '### Step 1.5: Disclose Effective Limits and Hard Stops',
    );
    expect(start, 'kickoff disclosure is live guidance').toBeGreaterThan(-1);
    const kickoff = autonomous
      .slice(start, autonomous.indexOf('### Step 2:', start))
      .replace(/\s+/g, ' ');
    for (const clause of [
      /phase_attempt_limits\.<pNN>/,
      /default_attempt_limit/,
      /used_attempts/,
      /pending_attempt/,
      /remaining capacity/i,
      /source.*override/i,
      /capacity is not permission/i,
      /failed-attempt.*terminal/i,
      /eligibility.*proof/i,
      /budget exhaustion/i,
      /malformed ledger.*unresolved pending/i,
      /immediate direction-required stop for a lost or unbindable exact target, with no fallback/i,
      /accepted-launch failure when neither same-handle continuation nor a lifecycle-authorized fresh recover launch at the same exact target can continue/i,
      /blocking review policy/i,
      /missing credentials/i,
      /repository authority/i,
      /product judgment/i,
      /destructive.*inventory gaps/i,
    ])
      expect(kickoff, clause.source).toMatch(clause);
    expect(kickoff).toMatch(
      /Continue-after-failure is a separate future policy choice, not authority supplied by this kickoff/i,
    );
    const guide = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/autonomy.md',
    );
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    expect(phase).toMatch(/default_attempt_limit: 10/);
    expect(guide).toContain('Default control: limit 10, used 3, remaining 7');
    expect(guide).toContain(
      'Phase override control: limit 2, used 1, remaining 1',
    );
    expect(guide).toMatch(/failed attempt.*terminal.*remaining capacity/i);
    for (const path of [
      '.agents/docs/autonomy-contract.md',
      '.agents/skills/oat-project-implement/references/phase-execution.md',
      '.agents/agents/oat-phase-implementer.md',
    ])
      expect(await readRepoFile(path), path).toMatch(
        /capacity is not permission/i,
      );
  });

  it('defines dedicated bounded phase recovery and zero-limit behavior', async () => {
    const implement = await readRawRepoFile(implementSkillPath);
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const state = await readRepoFile('.oat/templates/state.md');
    const lifecycle = `${implement}\n${phase}`;

    for (const content of [state, lifecycle]) {
      expect(content).toContain('oat_phase_recovery_policy');
      expect(content).toMatch(/default_attempt_limit:\s*10/);
      expect(content).toMatch(/phase_attempt_limits:/);
    }
    expect(lifecycle).toMatch(
      /default[\s\S]{0,100}10[\s\S]{0,180}phase-specific[\s\S]{0,180}0[\s\S]{0,40}20/i,
    );
    expect(lifecycle).toMatch(
      /project default[\s\S]{0,120}(?:limit|value)[\s\S]{0,80}`?0`?[\s\S]{0,240}stop[\s\S]{0,160}without edit[\s\S]{0,80}commit[\s\S]{0,100}consum[\s\S]{0,180}fallback/i,
    );
    expect(lifecycle).toMatch(
      /phase-specific[\s\S]{0,120}(?:limit|override)[\s\S]{0,80}`?0`?[\s\S]{0,240}stop[\s\S]{0,160}without edit[\s\S]{0,80}commit[\s\S]{0,100}consum[\s\S]{0,180}fallback/i,
    );
    expect(phase).toMatch(
      /Phase Scope:[\s\S]{0,2600}phase_recovery_limit:[\s\S]{0,160}phase_recovery_attempts_used:[\s\S]{0,500}original_request_id:[\s\S]{0,400}dispatch_target:/i,
    );
  });

  it('authorizes only mechanically bounded same-target append-only recovery', async () => {
    const agent = await readRepoFile('.agents/agents/oat-phase-implementer.md');
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const contract = `${agent}\n${phase}`;

    for (const defectClass of [
      'lint',
      'type',
      'test',
      'build',
      'composition',
    ]) {
      expect(contract, `${defectClass} automatic recovery`).toMatch(
        new RegExp(
          `${defectClass}[\\s\\S]{0,320}(?:automatic|eligible|recover|continu)`,
          'i',
        ),
      );
    }
    expect(contract).toMatch(
      /accepted task commit[\s\S]{0,220}immutable[\s\S]{0,220}same history position/i,
    );
    expect(contract).toMatch(
      /one append-only recovery commit[\s\S]{0,180}(?:per|for each)\s+successful\s+attempt/i,
    );
    expect(contract).toMatch(
      /mechanically related failures[\s\S]{0,220}same\s+verification\s+command[\s\S]{0,220}one\s+atomic[\s\S]{0,160}attempt[\s\S]{0,120}commit/i,
    );
    expect(contract).toMatch(
      /independent failures[\s\S]{0,180}separate attempts[\s\S]{0,120}commits/i,
    );
    expect(contract).toMatch(
      /attempt[\s\S]{0,120}consumed[\s\S]{0,180}before edit|before editing[\s\S]{0,180}consume(?:s|d)? one attempt/i,
    );
    expect(contract).toMatch(
      /failed edit[\s\S]{0,100}commit[\s\S]{0,120}re-verification[\s\S]{0,180}consume[\s\S]{0,160}no successful recovery commit/i,
    );
    expect(contract).toMatch(
      /three (?:recovery )?events[\s\S]{0,180}(?:elevated|warning)[\s\S]{0,180}continue/i,
    );
  });

  it('pins flake handling, provenance, recovery events, and fail-closed stops', async () => {
    const agent = await readRepoFile('.agents/agents/oat-phase-implementer.md');
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const contract = `${agent}\n${phase}\n${dispatch}`;

    expect(contract).toMatch(
      /one no-edit rerun[\s\S]{0,180}(?:without|does not)[\s\S]{0,160}(?:attempt consumption|consume an attempt)/i,
    );
    expect(contract).toMatch(
      /repeated unexplained failure[\s\S]{0,220}ambiguous[\s\S]{0,160}stop[\s\S]{0,120}without edit/i,
    );
    expect(contract).toMatch(
      /fresh same-target[\s\S]{0,220}original request[\s\S]{0,220}`continuation_events`/i,
    );
    expect(contract).toMatch(
      /exact target[\s\S]{0,180}(?:lost|cannot continue)[\s\S]{0,180}stop/i,
    );
    expect(contract).toMatch(
      /original request[\s\S]{0,160}original commit[\s\S]{0,160}defect class[\s\S]{0,160}discovered by[\s\S]{0,160}disposition[\s\S]{0,160}authorization[\s\S]{0,160}attempt[\s\S]{0,160}dispatch target[\s\S]{0,160}recovery commit[\s\S]{0,160}verification[\s\S]{0,160}reason/i,
    );
    expect(contract).toMatch(
      /exactly one (?:canonical )?recovery event[\s\S]{0,240}recovered[\s\S]{0,120}direction-required[\s\S]{0,120}failed-attempt/i,
    );
    expect(contract).toMatch(
      /defect count[\s\S]{0,120}prompt count[\s\S]{0,160}successful repair count[\s\S]{0,180}independent/i,
    );

    for (const stop of [
      'ambiguous',
      'architecture',
      'security',
      'product',
      'requirements',
      'non-mechanical',
      'destructive',
      'retry exhaustion',
      'dirty worktree',
      'cannot establish correctness',
      'missing original-request',
      'missing exact-target',
      'unverifiable commit range',
      'malformed recovery event',
      'governance cap',
    ]) {
      expect(contract, `${stop} stop boundary`).toMatch(
        new RegExp(`${stop}[\\s\\S]{0,260}(?:stop|block|direction)`, 'i'),
      );
    }
    expect(contract).toMatch(
      /implementation recovery[\s\S]{0,260}(?:must not|does not|never)[\s\S]{0,180}route escalation/i,
    );
  });

  it('preserves attempt usage, immutable history, and unchanged governance loops', async () => {
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const contract = `${phase}\n${dispatch}`;

    expect(contract).toMatch(
      /Add N attempts[\s\S]{0,180}used_attempts \+ N[\s\S]{0,160}phase_attempt_limits[\s\S]{0,140}20[\s\S]{0,200}(?:do not|never)[\s\S]{0,80}reset/i,
    );
    expect(contract).toMatch(
      /extension[\s\S]{0,180}preserve[\s\S]{0,120}exact implementation target/i,
    );
    expect(contract).toMatch(
      /amend[\s\S]{0,80}reset[\s\S]{0,80}rebase[\s\S]{0,80}squash[\s\S]{0,180}invalid/i,
    );
    expect(contract).toMatch(
      /dirty worktree[\s\S]{0,180}unverifiable\s+commit\s+range[\s\S]{0,180}missing\s+provenance[\s\S]{0,180}malformed\s+recovery\s+event[\s\S]{0,260}block/i,
    );
    expect(contract).toMatch(
      /review-fix[\s\S]{0,120}gate[\s\S]{0,180}`oat_orchestration_retry_limit`[\s\S]{0,220}unchanged/i,
    );
    expect(contract).toMatch(
      /three-cycle review[\s\S]{0,180}(?:cap|governance)[\s\S]{0,180}unchanged/i,
    );

    const baseCapture = 'PHASE_BASE_HEAD=$(git rev-parse HEAD)';
    const baseIndex = phase.indexOf(baseCapture);
    const scopeIndex = phase.indexOf('Send one self-contained Phase Scope');
    expect(baseIndex).toBeGreaterThan(-1);
    expect(scopeIndex).toBeGreaterThan(baseIndex);
    expect(phase.slice(baseIndex, scopeIndex)).not.toMatch(
      /dispatch|launch|spawn/i,
    );
  });

  it('defines an isolated fresh same-target recovery continuation mode', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const recover = agent.slice(agent.indexOf('## Mode: Recover'));

    expect(agent).toMatch(
      /mode[\s\S]{0,160}`implement`[\s\S]{0,80}`fix`[\s\S]{0,80}`recover`/i,
    );
    expect(recover).toMatch(
      /continuation\s+of\s+a\s+post-commit\s+recovery\s+attempt/i,
    );
    for (const field of [
      'original_request_id',
      'continuation_event',
      'recovery_base_head',
      'original_task_id',
      'original_commit',
      'defect_class',
      'discovered_by',
      'bounded_correction_scope',
      'bounded_files',
      'phase_recovery_limit',
      'phase_recovery_attempts_used',
      'pending_attempt',
      'focused_verification',
      'phase_verification',
      'dispatch_target',
      'dispatch_axes',
      'dispatch_stamp',
    ]) {
      expect(recover, `recover input ${field}`).toContain(field);
    }
    expect(recover).toMatch(
      /must\s+not\s+replay[\s\S]{0,180}planned\s+tasks[\s\S]{0,180}(?:must\s+not|does\s+not)[\s\S]{0,180}review\s+artifact/i,
    );
    expect(recover).toMatch(
      /HEAD\s+exactly\s+equals[\s\S]{0,160}`recovery_base_head`[\s\S]{0,260}(?:original commit|`original_commit`)[\s\S]{0,220}same\s+history\s+position/i,
    );
    expect(recover).toMatch(
      /exact launcher-owned target[\s\S]{0,220}(?:must|equals|matches)[\s\S]{0,180}original target/i,
    );
    expect(recover).toMatch(/Phase Recovery Continuation Report/);
    expect(recover).toMatch(
      /Original request ID:[\s\S]{0,120}Continuation event:[\s\S]{0,120}Original task\/commit:[\s\S]{0,160}Attempt:[\s\S]{0,160}Dispatch target:[\s\S]{0,160}Dispatch stamp:[\s\S]{0,160}Recovery commit:[\s\S]{0,120}Verification:/i,
    );
  });

  it('makes handle continuity alternatives compatible with exact-target recovery', async () => {
    const contracts = [
      [
        'phase agent',
        await readRawRepoFile('.agents/agents/oat-phase-implementer.md'),
      ],
      [
        'phase root',
        await readRawRepoFile(
          '.agents/skills/oat-project-implement/references/phase-execution.md',
        ),
      ],
    ] as const;

    for (const [name, contract] of contracts) {
      expect(contract, `${name} exact-target invariant`).toMatch(
        /exact target[\s\S]{0,220}(?:must remain|remains)[\s\S]{0,160}unchanged[\s\S]{0,80}bindable[\s\S]{0,180}regardless of handle/i,
      );
      expect(contract, `${name} same-handle branch`).toMatch(
        /handle[\s\S]{0,120}(?:available|resumable)[\s\S]{0,220}same-handle\s+continuation/i,
      );
      expect(contract, `${name} fresh-recover branch`).toMatch(
        /handle[\s\S]{0,160}(?:unavailable|unresumable|cannot be resumed)[\s\S]{0,260}unchanged[\s\S]{0,120}bindable\s+exact\s+target[\s\S]{0,260}lifecycle-authorized\s+recover\s+scope[\s\S]{0,220}reconciled\s+pending\s+attempt[\s\S]{0,220}continuation\s+linkage[\s\S]{0,260}(?:fresh\s+)?`?mode:\s*recover`?/i,
      );
      expect(contract, `${name} target-loss branch`).toMatch(
        /(?:lost|unbindable)\s+exact\s+target[\s\S]{0,220}direction-required[\s\S]{0,220}no\s+fallback/i,
      );
      expect(contract, `${name} handle-only eligibility`).toMatch(
        /handle\s+unavailability\s+alone[\s\S]{0,220}(?:does not|must not)[\s\S]{0,160}(?:ineligible|block|stop)/i,
      );
      expect(contract, `${name} contradictory conjunction`).not.toMatch(
        /accepted implementation handle and exact (?:launcher-owned dispatch )?target[\s\S]{0,80}remain (?:available|intact)/i,
      );
    }
  });

  it('prescribes verified capture-and-restore before a fresh child continues on a dirty tree', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );

    expect(phase).toMatch(
      /a\s+fresh\s+child\s+never\s+starts\s+on\s+a\s+dirty\s+tree/i,
    );
    expect(phase).toMatch(
      /dirty worktree[\s\S]{0,120}blocks continuation[\s\S]{0,240}`recovered_patch`[\s\S]{0,240}unverified[\s\S]{0,160}still blocks/i,
    );

    let cursor = -1;
    for (const step of [
      'capture-dirty-tree.mjs',
      'capture-script-unavailable',
      'cannot still be writing',
      'node "$CAPTURE_SCRIPT"',
      '--bounded-file',
      '`round-trip-failed`',
      'restore --staged',
      '`recovered_patch`',
      '--verify',
      '--expected-head',
      'git apply --index',
      'it as its first action',
      'continuation event',
    ]) {
      const next = phase.indexOf(step, cursor + 1);
      expect(next, `ordered capture chain step ${step}`).toBeGreaterThan(
        cursor,
      );
      cursor = next;
    }

    const contracts = [
      ['phase root', phase],
      ['phase agent', agent],
    ] as const;

    for (const [name, contract] of contracts) {
      // Resolved through installed scope, never a repository-relative literal:
      // a user-scope install has no `.agents/skills/...` under the process cwd,
      // and a MODULE_NOT_FOUND there is not one of the named stop reasons the
      // same prose requires the operator to report verbatim.
      expect(contract, `${name} capture script`).toContain(
        'scripts/capture-dirty-tree.mjs',
      );
      expect(contract, `${name} capture script resolution roots`).toMatch(
        /(?:\$\{SKILL_DIR:-\}|\$\{HOME:-\}\/\.agents\/skills)[\s\S]{0,400}scripts\/capture-dirty-tree\.mjs/,
      );
      // Per invoking block, not per file. `node ""` reads its program from
      // stdin and exits zero at EOF, so a block that runs the script without
      // resolving and guarding it in the same block reports an unverified
      // artifact as verified — shell variables do not survive across separate
      // tool invocations, and a guard in some other block does not protect it.
      const invokingBlocks = fencedBlocks(contract).filter((block) =>
        block.includes('node "$CAPTURE_SCRIPT"'),
      );
      expect(
        invokingBlocks.length,
        `${name} blocks invoking the capture script`,
      ).toBeGreaterThan(0);
      for (const [index, block] of invokingBlocks.entries()) {
        const label = `${name} capture invocation block ${index + 1}`;
        // Before the invocation, not merely somewhere in the block.
        expect(block, `${label} runs under set -eu`).toMatch(/^\s*set -eu$/m);
        expect(
          block.search(/^\s*set -eu$/m),
          `${label} sets -eu before it runs`,
        ).toBeLessThan(block.indexOf('node "$CAPTURE_SCRIPT"'));
        expect(block, `${label} binds the probed root`).toContain(
          'CAPTURE_SCRIPT="$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs"',
        );
        expect(block, `${label} terminates on a miss`).toMatch(
          /\[ -n "\$CAPTURE_SCRIPT" \] \|\| \{[\s\S]{0,160}capture-script-unavailable[\s\S]{0,80}exit 1/,
        );
        expect(
          block.indexOf('capture-script-unavailable'),
          `${label} guards before it runs`,
        ).toBeLessThan(block.indexOf('node "$CAPTURE_SCRIPT"'));
        // A bare `<placeholder>` after a flag is shell input redirection, not a
        // placeholder, so a block carrying one is not runnable verbatim.
        expect(block, `${label} has no unquoted placeholder`).not.toMatch(
          /--[a-z-]+ <[a-z_]+>/,
        );
      }
      // The verifier runs only for a briefed artifact. Unconditional again, the
      // artifact variables sit in an artifact-free retry's path, where `set -u`
      // exits before the ledger reconciliation that retry has to reach.
      const verifyingBlocks = invokingBlocks.filter((block) =>
        block.includes('--verify'),
      );
      expect(
        verifyingBlocks.length,
        `${name} blocks verifying an artifact`,
      ).toBeGreaterThan(0);
      for (const [index, block] of verifyingBlocks.entries()) {
        const label = `${name} verify block ${index + 1}`;
        // All three fields together, so a partial brief is a named stop rather
        // than an unbound-variable death under `set -u`.
        const guardAt = block.indexOf(
          'if [ -z "${ARTIFACT_DIR:-}${MANIFEST_DIGEST:-}${ARTIFACT_SIZE:-}" ]; then',
        );
        expect(
          guardAt,
          `${label} is conditional on a complete briefed artifact`,
        ).toBeGreaterThan(-1);
        expect(block, `${label} names the partial-brief stop`).toMatch(
          /artifact-verification-failed: a partial recovered_patch is unusable/,
        );
        // Bounded by this branch's own closer — the FIRST `fi` at the guard's
        // indentation — not by the last `fi` in the block. Taking the last one
        // would let a `fi` moved above the verifier pass unnoticed.
        const lineStart = block.lastIndexOf('\n', guardAt) + 1;
        const indent = block.slice(lineStart, guardAt);
        const closeMatch = new RegExp(`^${indent}fi$`, 'm').exec(
          block.slice(guardAt),
        );
        const closeAt = closeMatch ? guardAt + closeMatch.index : -1;
        expect(closeAt, `${label} closes its branch`).toBeGreaterThan(guardAt);
        for (const token of [
          '--verify',
          '"$ARTIFACT_DIR"',
          '"$MANIFEST_DIGEST"',
          '"$ARTIFACT_SIZE"',
        ]) {
          expect(
            block.indexOf(token),
            `${label} opens ${token} inside the branch`,
          ).toBeGreaterThan(guardAt);
          expect(
            block.lastIndexOf(token),
            `${label} closes ${token} inside the branch`,
          ).toBeLessThan(closeAt);
        }
      }
      expect(
        contract,
        `${name} no repo-relative capture invocation`,
      ).not.toMatch(
        /node\s+"?\.agents\/skills\/oat-project-implement\/scripts\/capture-dirty-tree\.mjs/,
      );
      for (const reason of [
        'active-writer',
        'unsupported-dirt',
        'round-trip-failed',
        'artifact-verification-failed',
      ]) {
        // Presence is not enough: each reason has to sit inside a clause that
        // still calls it a stop, so a prose rewrite cannot quietly turn one
        // into a best-effort path.
        expect(contract, `${name} ${reason} stop clause`).toMatch(
          new RegExp(`${reason}[\\s\\S]{0,320}\\bstop`, 'i'),
        );
      }
      expect(contract, `${name} recovered_patch brief field`).toMatch(
        /recovered_patch:\s*\{\s*artifact,\s*manifest_digest,\s*size,\s*stat,\s*components\s*\}/,
      );
      expect(contract, `${name} artifact lives outside the worktree`).toMatch(
        /`artifact`\s+is\s+a\s+readable\s+path\s+outside\s+the\s+worktree,\s+never\s+a\s+mutable\s+worktree\s+path/i,
      );
      expect(contract, `${name} verifies before applying`).toMatch(
        /--verify[\s\S]{0,300}--manifest-digest[\s\S]{0,120}--size[\s\S]{0,160}--expected-head[\s\S]{0,2400}git apply --index/i,
      );
      expect(contract, `${name} reconciles the artifact base`).toMatch(
        /integrity is not base agreement/i,
      );
      expect(contract, `${name} refuses a best-effort restore`).toMatch(
        /(?:never|no)[\s\S]{0,120}best-effort restore/i,
      );
    }
  });

  it('reconciles the pending attempt before the recovered patch is applied and committed', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );

    // Applying and committing the artifact before the ledger reconciliation
    // put a new commit on the phase branch whenever the reconcile blocked.
    // The retry then failed the exact-HEAD check against `recovery_base_head`
    // and the phase parked with no contract path to continue, so the
    // reconciliation — and every other precondition that can park the phase —
    // has to finish while the branch is still exactly at its briefed base.
    // Bounded to the sequence under test. `indexOf('## Mode: Recover')` would
    // land on the inline cross-reference inside Mode: Implement, dragging that
    // mode's own apply-and-commit sentence into the comparison.
    const recoverStart = agent.indexOf('\n## Mode: Recover\n');
    expect(recoverStart, 'phase agent recover heading').toBeGreaterThan(-1);
    const recoverEnd = agent.indexOf('\n## ', recoverStart + 1);
    const recover = agent.slice(
      recoverStart,
      recoverEnd > -1 ? recoverEnd : undefined,
    );
    const sequenceStart = phase.indexOf(
      "**Recovering a lost child's uncommitted work.**",
    );
    expect(sequenceStart, 'phase root capture sequence').toBeGreaterThan(-1);
    const sequence = phase.slice(
      sequenceStart,
      phase.indexOf('Attempt accounting uses exactly one', sequenceStart),
    );

    const surfaces = [
      [
        'phase agent',
        recover,
        /Reconcile the authoritative\s+`pending_attempt`/,
        /Only now apply the verified\s+`recovered_patch`/,
      ],
      [
        'phase root',
        sequence,
        /pending-attempt\s+reconciliation/,
        /before it applies or commits anything/,
      ],
    ] as const;

    for (const [name, contract, reconcile, ordering] of surfaces) {
      // Searched, not indexed: the contracts wrap, so a literal phrase can
      // straddle a newline.
      const reconcileAt = contract.search(reconcile);
      const applyAt = contract.search(/git apply --index/);
      const commitAt = contract.search(
        /commit\s+it as (?:your|its) first action/,
      );

      // Position alone would survive a rewrite that keeps the words and
      // reverses the meaning, so pin the clause that states the ordering and
      // reject its negation.
      expect(contract, `${name} states the ordering`).toMatch(ordering);
      expect(contract, `${name} does not invert the ordering`).not.toMatch(
        /(?:after|once) it (?:applies|has applied|commits|has committed)[\s\S]{0,120}reconcil/i,
      );
      expect(
        contract,
        `${name} does not negate the first-action commit`,
      ).not.toMatch(
        /(?:do not|never|must not)\s+commit\s+it as (?:your|its) first action/i,
      );

      expect(reconcileAt, `${name} states the reconciliation`).toBeGreaterThan(
        -1,
      );
      expect(applyAt, `${name} states the apply`).toBeGreaterThan(-1);
      expect(
        commitAt,
        `${name} states the first-action commit`,
      ).toBeGreaterThan(-1);
      expect(reconcileAt, `${name} reconciles before applying`).toBeLessThan(
        applyAt,
      );
      expect(reconcileAt, `${name} reconciles before committing`).toBeLessThan(
        commitAt,
      );
      expect(
        contract,
        `${name} a precondition stop leaves the briefed base intact`,
      ).toMatch(/leaves the branch exactly at\s+`recovery_base_head`/);
      // And the other direction: once the recovery commit exists it is the
      // base a retry is measured against, so a legitimate retry can proceed.
      expect(contract, `${name} retry base after a recovery commit`).toMatch(
        /`recovery_base_head`[\s\S]{0,80}(?:is|set to)[\s\S]{0,120}that recovery commit/,
      );
      expect(
        contract,
        `${name} the retry brief drops the committed artifact`,
      ).toMatch(/(?:without|omits) the already-committed artifact/);
      // And that artifact-free brief must still reach the reconciliation
      // rather than parking on an unset artifact variable.
      const skipAt = contract.search(
        /skips verification and continues to the ledger\s+reconciliation/,
      );
      expect(
        skipAt,
        `${name} an artifact-free brief skips verification`,
      ).toBeGreaterThan(-1);
      expect(
        skipAt,
        `${name} skips verification before the reconciliation`,
      ).toBeLessThan(reconcileAt);
      expect(contract, `${name} the artifact-free apply is a no-op`).toMatch(
        /(?:step 4|apply step) is a no-op/,
      );
    }
  });

  it('uses one monotonic durable per-phase attempt ledger across resumes', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const state = await readRepoFile('.oat/templates/state.md');
    const contract = `${phase}\n${agent}`;

    expect(state).toMatch(
      /phase_attempt_usage:[\s\S]{0,260}pNN:[\s\S]{0,160}used_attempts:\s*0[\s\S]{0,160}pending_attempt:/i,
    );
    expect(contract).toMatch(
      /authoritative[\s\S]{0,180}`?phase_attempt_usage`?[\s\S]{0,220}state\.md/i,
    );
    expect(contract).toMatch(
      /atomic[\s\S]{0,180}increment[\s\S]{0,180}used_attempts[\s\S]{0,220}pending_attempt[\s\S]{0,220}before edit/i,
    );
    expect(contract).toMatch(
      /nonzero[\s\S]{0,160}used_attempts[\s\S]{0,220}(?:resume|continu)/i,
    );
    expect(contract).toMatch(
      /pending attempt[\s\S]{0,260}reconcile[\s\S]{0,220}(?:same attempt|must not consume another)/i,
    );
    expect(contract).toMatch(
      /unreconciled[\s\S]{0,220}(?:reject|block|stop)[\s\S]{0,180}resume/i,
    );
    expect(contract).toMatch(
      /used_attempts[\s\S]{0,160}(?:equal to|>=|at least)[\s\S]{0,120}phase_recovery_limit[\s\S]{0,220}exhaust/i,
    );
    expect(contract).toMatch(
      /interruption[\s\S]{0,260}(?:preserve|survive)[\s\S]{0,220}(?:consumed|usage|attempt)/i,
    );
  });

  it('defines an ordered recovery ledger handoff transition matrix', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const normalizedAgent = agent.replaceAll('`', '').replaceAll(/\s+/g, ' ');
    const verifier = phase.slice(
      phase.indexOf('#### Verify the Phase Report'),
      phase.indexOf('### Per-Phase Review'),
    );
    const normalizedVerifier = verifier.replaceAll(/\s+/g, ' ');

    const agentReservation = normalizedAgent.indexOf(
      'Before the first code edit for a new recovery attempt',
    );
    const agentTerminalMark = normalizedAgent.indexOf(
      'pre-commit pass atomically marks the pending entry completed',
      agentReservation,
    );
    const agentAuthoritativeRerun = normalizedAgent.indexOf(
      'Immediately rerun both checks against committed HEAD',
      agentTerminalMark,
    );
    const agentCommittedHandoff = normalizedAgent.indexOf(
      'committed pre-bookkeeping terminal handoff',
      agentAuthoritativeRerun,
    );
    const agentRootClear = normalizedAgent.indexOf(
      'Root clears an attempted-recovery marker',
      agentCommittedHandoff,
    );
    expect(
      [
        agentReservation,
        agentTerminalMark,
        agentAuthoritativeRerun,
        agentCommittedHandoff,
        agentRootClear,
      ],
      'phase-agent reservation → candidate marker → authoritative rerun → committed handoff → root clear order',
    ).toEqual(
      [
        ...new Set([
          agentReservation,
          agentTerminalMark,
          agentAuthoritativeRerun,
          agentCommittedHandoff,
          agentRootClear,
        ]),
      ].sort((left, right) => left - right),
    );
    expect(agentReservation).toBeGreaterThan(-1);

    const matrixStart = normalizedVerifier.indexOf(
      'Pre-bookkeeping terminal handoff matrix',
    );
    const directionRequiredValidation = normalizedVerifier.indexOf(
      '| `direction-required` before any attempt |',
      matrixStart,
    );
    const recoveredValidation = normalizedVerifier.indexOf(
      '| Recovery reported as `recovered` |',
      directionRequiredValidation,
    );
    const failedValidation = normalizedVerifier.indexOf(
      '| Recovery reported as `failed-attempt` |',
      recoveredValidation,
    );
    const rejectionRows = normalizedVerifier.indexOf(
      '| Attempt reported with `pending_attempt: null` |',
      failedValidation,
    );
    const validatedClear = normalizedVerifier.indexOf(
      'Only after a selected `recovered` or `failed-attempt` row validates completely may root bookkeeping clear `pending_attempt`',
      rejectionRows,
    );
    const settledState = normalizedVerifier.indexOf(
      'The post-bookkeeping result is the only settled state for an attempted recovery',
      validatedClear,
    );
    expect(
      [
        matrixStart,
        directionRequiredValidation,
        recoveredValidation,
        failedValidation,
        rejectionRows,
        validatedClear,
        settledState,
      ],
      'root pre-bookkeeping matrix → validation → clear → settled order',
    ).toEqual(
      [
        ...new Set([
          matrixStart,
          directionRequiredValidation,
          recoveredValidation,
          failedValidation,
          rejectionRows,
          validatedClear,
          settledState,
        ]),
      ].sort((left, right) => left - right),
    );
    expect(matrixStart).toBeGreaterThan(-1);

    expect(verifier).toMatch(
      /\|\s*No recovery attempt reported\s*\|\s*`pending_attempt: null`[\s\S]{0,360}success may continue/i,
    );
    expect(verifier).toMatch(
      /\|\s*`direction-required` before any attempt\s*\|\s*`pending_attempt: null`[\s\S]{0,520}canonical `direction-required` event[\s\S]{0,360}unchanged usage[\s\S]{0,360}no reservation, edit, or recovery commit[\s\S]{0,360}record the event[\s\S]{0,180}stop/i,
    );
    expect(verifier).toMatch(
      /\|\s*Recovery reported as `recovered`\s*\|\s*Matching committed `completed` marker[\s\S]{0,520}immutable original history[\s\S]{0,360}recovery commit[\s\S]{0,360}exact target and axes[\s\S]{0,360}canonical `recovered` event[\s\S]{0,360}attempt count[\s\S]{0,360}verification/i,
    );
    expect(verifier).toMatch(
      /\|\s*Recovery reported as `failed-attempt`\s*\|\s*Matching committed `failed` marker[\s\S]{0,520}terminal-stop report[\s\S]{0,360}event[\s\S]{0,360}immutable history[\s\S]{0,360}accounting[\s\S]{0,360}stop disposition/i,
    );
    for (const invalid of [
      'Attempt reported with `pending_attempt: null`',
      'Terminal status or identity mismatch',
      'Marker status `active`',
      'Any other unreconciled or contradictory state',
    ]) {
      expect(verifier, invalid).toMatch(
        new RegExp(
          `\\|\\s*${invalid.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\|[\\s\\S]{0,520}fail closed[\\s\\S]{0,240}no bookkeeping`,
          'i',
        ),
      );
    }
    expect(normalizedVerifier).toContain(
      'Only after a selected `recovered` or `failed-attempt` row validates completely may root bookkeeping clear `pending_attempt`, append the validated canonical event, and preserve monotonic `used_attempts`.',
    );
    expect(normalizedVerifier).toContain(
      'For `failed-attempt`, clearing must also preserve the terminal-stop disposition and then stop.',
    );
    expect(normalizedVerifier).toContain(
      'only for a Phase Implementation Report, verify each planned task commit is exactly one append-only commit in plan order',
    );
    expect(normalizedVerifier).toContain(
      'never require a Phase Recovery Continuation Report to replay or restate all planned task outcomes',
    );
    expect(normalizedVerifier).toContain(
      'for each reported attempted recovery (`recovered` or `failed-attempt`)',
    );
    expect(normalizedVerifier).toContain(
      'for a pre-attempt `direction-required` event',
    );
  });

  it('makes committed-tree verification authoritative for recovery outcomes', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const recover = agent.slice(
      agent.indexOf('## Mode: Recover'),
      agent.indexOf('## Mode: Fix'),
    );
    const normalizedRecover = recover.replaceAll(/\s+/g, ' ');

    expect(normalizedRecover).toMatch(
      /run `focused_verification` and `phase_verification` before creating a candidate commit/i,
    );
    expect(normalizedRecover).toMatch(
      /mark the pending entry `completed`[\s\S]{0,240}append-only candidate recovery commit/i,
    );
    expect(normalizedRecover).toMatch(
      /rerun `focused_verification` and `phase_verification` against the committed HEAD[\s\S]{0,180}authoritative/i,
    );
    expect(normalizedRecover).toMatch(
      /failure[\s\S]{0,180}replace `completed` with `failed`[\s\S]{0,220}ledger-only transition/i,
    );
    expect(normalizedRecover).toMatch(/claim no successful recovery commit/i);
  });

  it('distinguishes a reserved final attempt from a new exhausted attempt', async () => {
    const contracts = [
      [
        'phase root',
        await readRawRepoFile(
          '.agents/skills/oat-project-implement/references/phase-execution.md',
        ),
      ],
      [
        'phase agent',
        await readRawRepoFile('.agents/agents/oat-phase-implementer.md'),
      ],
    ] as const;

    for (const [name, contract] of contracts) {
      expect(
        contract,
        `${name} completes a reconciled final reservation`,
      ).toMatch(
        /limit\s*=\s*1[\s\S]{0,120}used\s*=\s*1[\s\S]{0,220}(?:fully|complete)[\s-]*reconcil(?:ed|iation)[\s\S]{0,180}matching\s+`?pending_attempt`?[\s\S]{0,260}continue[\s\S]{0,180}finish[\s\S]{0,160}same\s+(?:reserved\s+)?attempt[\s\S]{0,220}(?:without|must not)[\s\S]{0,100}(?:increment|consume)/i,
      );
      expect(contract, `${name} refuses a new exhausted reservation`).toMatch(
        /limit\s*=\s*1[\s\S]{0,120}used\s*=\s*1[\s\S]{0,220}no\s+`?pending_attempt`?[\s\S]{0,260}direction-required[\s\S]{0,180}before\s+edit[\s\S]{0,220}no\s+(?:new\s+)?reservation[\s\S]{0,180}no\s+fallback/i,
      );
    }
  });

  it('gives the isolated phase agent the exact canonical recovery event schema', async () => {
    const agent = await readRawRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const heading = '### Recovery Event {event-id}';
    const labels = [
      '- Phase/task:',
      '- Original request:',
      '- Original commit:',
      '- Defect class:',
      '- Discovered by:',
      '- Disposition:',
      '- Authorization:',
      '- Attempt:',
      '- Dispatch target:',
      '- Recovery commit:',
      '- Verification:',
      '- Reason:',
    ];

    let previous = agent.indexOf(heading);
    expect(previous).toBeGreaterThan(-1);
    for (const label of labels) {
      const index = agent.indexOf(label, previous + 1);
      expect(index, `${label} ordering`).toBeGreaterThan(previous);
      previous = index;
    }
    expect(agent).toContain(
      'Defect class: lint | type | test | build | composition | other',
    );
    expect(agent).toContain(
      'Disposition: recovered | direction-required | failed-attempt',
    );
    expect(agent).toContain(
      'Authorization: phase-standing | operator-extension | operator-scope',
    );
  });

  it('validates accepted phase reports through an explicit status matrix', async () => {
    const phase = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const verifier = phase.slice(
      phase.indexOf('#### Verify the Phase Report'),
      phase.indexOf('### Per-Phase Review'),
    );

    expect(verifier).toMatch(/status matrix/i);
    expect(verifier).toMatch(
      /\|\s*`DONE`\s*\|[\s\S]{0,160}accepted success[\s\S]{0,160}continue/i,
    );
    expect(verifier).toMatch(
      /\|\s*`DONE_WITH_CONCERNS`\s*\|[\s\S]{0,260}accepted success[\s\S]{0,260}accepted terminal stop/i,
    );
    expect(verifier).toMatch(
      /\|\s*`BLOCKED`\s*\|[\s\S]{0,180}accepted terminal stop/i,
    );
    expect(verifier).toMatch(
      /accepted terminal-stop branch[\s\S]{0,280}provenance[\s\S]{0,180}attempt accounting[\s\S]{0,180}immutable history[\s\S]{0,180}(?:event shape|canonical recovery event)/i,
    );
    expect(verifier).toMatch(
      /`BLOCKED`[\s\S]{0,260}stop[\s\S]{0,180}(?:without|never)[\s\S]{0,160}continuation[\s\S]{0,160}fallback/i,
    );
  });

  it('documents adaptive named ceilings and exact task-worker dispatch', async () => {
    const configuration = await readRepoFile(
      'apps/oat-docs/docs/reference/configuration.md',
    );
    const dispatch = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/dispatch-ceiling.md',
    );
    const providers = await readRepoFile(
      'apps/oat-docs/docs/provider-sync/providers.md',
    );
    const execution = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/execution/implementation-execution.md',
    );

    for (const [name, content] of [
      ['configuration', configuration],
      ['dispatch policy', dispatch],
      ['provider sync', providers],
      ['implementation execution', execution],
    ] as const) {
      expect(content, `${name} named maximum`).toMatch(
        /named (?:tier|ceiling|maximum)[\s\S]{0,220}maximum/i,
      );
      expect(content, `${name} ordered candidates`).toMatch(
        /ordered (?:provider )?candidate|candidate ladder/i,
      );
    }

    for (const scope of ['--shared', '--local', '--user']) {
      expect(configuration, `configuration adoption ${scope}`).toContain(
        `oat config adopt dispatch-matrix ${scope}`,
      );
    }
    expect(configuration).toMatch(
      /project-specific[\s\S]{0,160}(?:policy|ceiling)[\s\S]{0,220}(?:must not|do not|never)[\s\S]{0,120}(?:user|~\/\.oat)/i,
    );
    expect(configuration).toContain('--ceiling-tier');
    expect(configuration).toContain('source: invocation');
    expect(configuration).toContain('cellSource');

    expect(dispatch).toMatch(
      /High[\s\S]{0,260}Economy[\s\S]{0,140}Balanced[\s\S]{0,140}High[\s\S]{0,180}(?:eligible|available)/,
    );
    expect(dispatch).toContain('candidates');
    expect(dispatch).toContain('--ceiling-tier');
    expect(dispatch).toContain('--candidate-model');
    expect(dispatch).toContain('--candidate-effort');
    expect(dispatch).not.toMatch(
      /oat_dispatch_policy:[\s\S]{0,220}providers:/i,
    );

    expect(providers).toMatch(
      /project-config[\s\S]{0,260}(?:tracked|version-controlled)[\s\S]{0,260}user-config[\s\S]{0,180}~\/\.codex/i,
    );
    expect(providers).toMatch(
      /phase implementer[\s\S]{0,300}directly executes/i,
    );
    expect(providers).toMatch(/optional nested/i);
    expect(providers).toContain('providers.claude.dispatchArgs.model');
    expect(providers).toContain('providers.cursor.dispatchArgs.variant');
    expect(providers).toMatch(
      /Cursor[\s\S]{0,300}(?:materialized|native)[\s\S]{0,240}variant/i,
    );

    expect(execution).toMatch(/root[\s\S]{0,160}phase implementer/i);
    expect(execution).toMatch(/one exact\s+phase implementer target/i);
    expect(execution).toMatch(/Phase Scope[\s\S]{0,600}phase_id:/i);
    expect(execution).toMatch(
      /serial(?:ly)?[\s\S]{0,220}(?:same|one) worktree/i,
    );
    expect(execution).toMatch(
      /directly (?:implements|executes)[\s\S]{0,220}(?:planned|phase) tasks?/i,
    );
    expect(execution).toContain('--ceiling-tier');
    expect(execution).toContain('providers.codex.dispatchArgs.variant');
    expect(execution).toContain('providers.claude.dispatchArgs.model');
    expect(execution).toContain('providers.cursor.dispatchArgs.variant');

    for (const [name, content] of [
      ['dispatch policy', dispatch],
      ['implementation execution', execution],
    ] as const) {
      expect(content, `${name} no exact-family policy mapping`).not.toContain(
        'min(preferred, cap)',
      );
      expect(content, `${name} root-owned phase execution`).toMatch(
        /phase implementer[\s\S]{0,300}(?:executes|implements)[\s\S]{0,200}tasks?/i,
      );
    }
  });

  it('documents Cursor materialization, ownership, and evidence boundaries', async () => {
    const providers = await readRepoFile(
      'apps/oat-docs/docs/provider-sync/providers.md',
    );
    const dispatch = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/dispatch-ceiling.md',
    );
    const execution = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/execution/implementation-execution.md',
    );
    const lifecycle = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/lifecycle.md',
    );
    const artifacts = await readRepoFile(
      'apps/oat-docs/docs/reference/project-artifacts.md',
    );
    const configuration = await readRepoFile(
      'apps/oat-docs/docs/reference/configuration.md',
    );

    for (const [name, content] of [
      ['providers', providers],
      ['dispatch', dispatch],
      ['execution', execution],
      ['lifecycle', lifecycle],
      ['artifacts', artifacts],
      ['configuration', configuration],
    ] as const) {
      expect(content, `${name} Cursor native variant`).toContain(
        'providers.cursor.dispatchArgs.variant',
      );
      expect(content, `${name} no stale Cursor model argument`).not.toContain(
        'providers.cursor.dispatchArgs.model',
      );
    }

    for (const [name, content] of [
      ['providers', providers],
      ['dispatch', dispatch],
      ['configuration', configuration],
    ] as const) {
      expect(content, `${name} flat ladder ID`).toMatch(/flat(?: ladder)? ID/i);
      expect(
        content,
        `${name} verified bracket and exact-ID frontmatter mappings`,
      ).toMatch(
        /frontmatter model[\s\S]{0,160}bracket(?:-form)?[\s\S]{0,160}exact IDs?/i,
      );
      expect(content, `${name} supported ownership`).toContain(
        'supported-catalogue',
      );
      expect(content, `${name} project ownership`).toContain('project-config');
      expect(content, `${name} user ownership`).toContain('user-config');
      expect(content, `${name} silent fallback risk`).toMatch(
        /silent(?:ly)? fallback/i,
      );
      expect(content, `${name} doctor availability`).toMatch(
        /oat doctor[\s\S]{0,180}(?:catalogue|catalog|availability)/i,
      );
      expect(content, `${name} configured provenance`).toMatch(
        /configured[\s\S]{0,220}(?:not-reported|runtime identity)/i,
      );
    }
  });

  it('requires Cursor implementer dispatch to select a classified candidate', async () => {
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    // Guard both markers before slicing: a missing one yields -1, which would
    // silently widen the slice to most of the file and let the assertions below
    // pass against text outside the Cursor rules.
    const cursorStart = dispatch.indexOf('Cursor rules:');
    const cursorEnd = dispatch.indexOf('Payload-first invariant');
    expect(cursorStart).toBeGreaterThanOrEqual(0);
    expect(cursorEnd).toBeGreaterThan(cursorStart);
    const cursorRules = dispatch.slice(cursorStart, cursorEnd);

    // Selection defers to the canonical mechanics contract instead of
    // restating it from the provider guidance table. Merging the two is what
    // produced a rule keyed on a taxonomy the Cursor table is not indexed by.
    expect(cursorRules).toMatch(
      /Task-Class Resolution contract in\s+`oat-dispatch-subagents\/references\/provider-cursor\.md`/,
    );
    expect(cursorRules).toMatch(/do not restate it here/i);

    // A phase classified below the ceiling must have somewhere to land.
    expect(cursorRules).toMatch(
      /lowest tier through the project's named maximum/,
    );

    // Omitting the flag resolves cleanly and returns the cap, so the contract
    // has to name both the requirement and the signature it leaves behind.
    expect(cursorRules).toMatch(/`--candidate-model` is required/);
    expect(cursorRules).toMatch(
      /`selectionMode=capped` with the selected model equal to the cap/,
    );
    expect(cursorRules).toMatch(/ceiling is a maximum, not a target/);
  });

  it('logs a provider-neutral task class alongside the selected candidate', async () => {
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );

    expect(dispatch).toContain(
      'Classified task class: {mechanical-recon | intelligent-recon | default-implementation | hard-reasoning | consequential | not-classified}',
    );
    // The log must reuse the generic record vocabulary rather than defining a
    // second one.
    expect(dispatch).toMatch(
      /`task_class` field in\s+`oat-dispatch-subagents\/references\/record-schema\.md`/,
    );
    expect(dispatch).toMatch(/Do not introduce a second vocabulary here/i);
    expect(dispatch).toMatch(
      /`not-classified`[\s\S]{0,300}`Selection mode: capped`/,
    );
  });

  it('binds Claude effort to the exact generated variant while preserving model-only dispatch', async () => {
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const claudeStart = dispatch.indexOf('Claude rules:');
    const claudeEnd = dispatch.indexOf('Cursor rules:');
    expect(claudeStart).toBeGreaterThanOrEqual(0);
    expect(claudeEnd).toBeGreaterThan(claudeStart);
    const claudeRules = dispatch.slice(claudeStart, claudeEnd);

    expect(claudeRules).toContain('providers.claude.dispatchArgs.variant');
    expect(claudeRules).toMatch(/no per-call effort field/i);
    expect(claudeRules).toMatch(
      /call also includes `model`[\s\S]{0,80}must equal/i,
    );
    expect(claudeRules).toMatch(
      /legacy model-only[\s\S]{0,160}providers\.claude\.dispatchArgs\.model/i,
    );
    expect(claudeRules).toMatch(
      /effort_axis=selected:<effort>[\s\S]{0,180}resolver output/i,
    );
    expect(claudeRules).toContain(
      '--candidate-model <preferred-model> --candidate-effort <preferred-effort>',
    );
    expect(claudeRules).toContain('--task-effort <preferred-effort>');
    expect(claudeRules).toMatch(
      /model-only choice[\s\S]{0,180}--preferred <preferred-model>[\s\S]{0,180}no selected effort/i,
    );
    expect(claudeRules).not.toContain('--preferred-effort');
    expect(claudeRules).toContain('oat project dispatch record');
    expect(claudeRules).toContain('claudeLaunch');
    expect(claudeRules).toContain('recordBase');
    expect(claudeRules).toMatch(
      /status: validated-only[\s\S]{0,260}record\.payload\.variant/i,
    );
    expect(claudeRules).toMatch(
      /rejects a missing or stale variant[\s\S]{0,180}conflicting per-call model/i,
    );
    expect(claudeRules).not.toMatch(/effort_axis=not-applicable/);
    // The managed input is produced and exemplified, never placeholder-only.
    expect(claudeRules).toContain('oat project dispatch canonical-role');
    expect(claudeRules).toMatch(
      /canonical-role[\s\S]{0,200}--request-id[\s\S]{0,120}--skill-dir/,
    );
    expect(claudeRules).toContain(
      'oat-dispatch-subagents/references/managed-claude-example.json',
    );
    expect(claudeRules).toMatch(/every\s+violation[\s\S]{0,200}one\s+run/i);
    expect(dispatch).not.toContain('<generic-nonderived-field>');
    expect(dispatch).not.toContain('<canonical-role-resolution-field>');

    const reviewer = await readRepoFile('.agents/agents/oat-reviewer.md');
    expect(reviewer).toContain('providers.claude.dispatchArgs.variant');
    expect(reviewer).toMatch(/frontmatter applies both model and effort/i);
    expect(reviewer).toMatch(/legacy model-only and inherited/i);

    expect(dispatch).toContain(
      'Dispatch policy: balanced; selected=claude-sonnet-5-5/high; cap=claude-sonnet-5-5/high (claude, enforced — native variant oat-phase-implementer-claude-claude-sonnet-5-5-high)',
    );
    expect(dispatch).not.toContain(
      'Dispatch policy: balanced; selected=sonnet; cap=sonnet (claude, enforced — Task model arg)',
    );

    const phaseExecution = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    expect(phaseExecution).toMatch(
      /mandatory validation-only managed-Claude record boundary/i,
    );
  });

  it('keeps every phase and public lifecycle launch consumer effort-aware', async () => {
    const phaseExecution = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/phase-execution.md',
    );
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const lifecycle = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/lifecycle.md',
    );
    const implementation = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/execution/implementation-execution.md',
    );
    const artifacts = await readRepoFile(
      'apps/oat-docs/docs/reference/project-artifacts.md',
    );

    const consumers = [
      phaseExecution.slice(
        phaseExecution.indexOf('Codex first uses'),
        phaseExecution.indexOf('The phase recovery limit'),
      ),
      dispatch.slice(
        dispatch.indexOf('Read `providers.<active-provider>`'),
        dispatch.indexOf('1. **Preferred-selection branch:**'),
      ),
      lifecycle.slice(
        lifecycle.indexOf('A concrete managed reviewer remains bound'),
        lifecycle.indexOf('Within either tier'),
      ),
      implementation.slice(
        implementation.indexOf('Provider controls remain exact'),
        implementation.indexOf('See [Dispatch Policy]'),
      ),
      artifacts.slice(
        artifacts.indexOf('- Parallelism is only honored at Tier 1'),
        artifacts.indexOf('**Authoring responsibility:**'),
      ),
    ];

    for (const [index, consumer] of consumers.entries()) {
      expect(consumer, `launch consumer ${index} effort variant`).toContain(
        'providers.claude.dispatchArgs.variant',
      );
      expect(consumer, `launch consumer ${index} legacy model`).toContain(
        'providers.claude.dispatchArgs.model',
      );
      expect(consumer, `launch consumer ${index} conditional split`).toMatch(
        /effort-pinned[\s\S]{0,360}legacy model-only/i,
      );
    }
  });

  it('keeps the planning recommendation display aligned with the bundled matrix', async () => {
    const recommendation = JSON.parse(
      await readRepoFile(
        'packages/cli/config/dispatch-matrix-recommendation.json',
      ),
    );
    const planWriting = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const renderCandidate = (candidate: unknown): string => {
      if (typeof candidate === 'string') return candidate;
      const target = candidate as { model: string; effort: string };
      return `${target.model}/${target.effort}`;
    };

    for (const tier of ['economy', 'balanced', 'high', 'frontier']) {
      const rendered = recommendation.providers.claude[tier].candidates
        .map(renderCandidate)
        .join(', ');
      expect(planWriting).toContain(rendered);
    }
    for (const tier of ['economy', 'balanced', 'high', 'frontier']) {
      const rendered = recommendation.providers.codex[tier].candidates
        .map(renderCandidate)
        .join(', ');
      expect(planWriting).toContain(rendered);
    }
    for (const tier of ['economy', 'balanced', 'high', 'frontier']) {
      const rendered = recommendation.providers.cursor[tier].candidates
        .map((candidate: string) => `\`${candidate}\``)
        .join(', ');
      expect(planWriting).toContain(rendered);
    }
  });

  it('mirrors every resolver selection mode in the structured dispatch log', async () => {
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );
    const resolver = await readRawRepoFile(
      'packages/cli/src/commands/project/dispatch-ceiling/index.ts',
    );

    const union = /type DispatchSelectionMode =\s*([\s\S]*?);/.exec(
      resolver,
    )?.[1];
    expect(union).toBeDefined();
    const resolverModes = [...(union ?? '').matchAll(/'([a-z-]+)'/g)].map(
      (match) => match[1] ?? '',
    );
    expect(resolverModes).toContain('candidate');

    const logged = /^Selection mode: \{([^}]+)\}$/m.exec(dispatch)?.[1];
    expect(logged).toBeDefined();
    const loggedModes = (logged ?? '').split('|').map((value) => value.trim());

    // A mode the resolver can return but the log cannot express forces a
    // correct dispatch to record a value that means something else. The
    // exact-candidate branch returns `candidate`, so omitting it pushes a
    // properly classified selection onto `capped`, the skipped-selection
    // signature.
    expect(loggedModes.toSorted()).toEqual(resolverModes.toSorted());
  });

  it('keeps preferred and exact-candidate resolver selection mutually exclusive', async () => {
    const dispatch = await readRawRepoFile(
      '.agents/skills/oat-project-implement/references/dispatch-and-dry-run.md',
    );

    expect(dispatch).toMatch(/two mutually exclusive\s+selection\s+paths/i);
    expect(dispatch).toMatch(
      /preferred-selection branch[\s\S]{0,500}`--preferred[\s\S]{0,400}exact-candidate branch/i,
    );
    expect(dispatch).toMatch(
      /exact-candidate branch[\s\S]{0,500}`--candidate-model`[\s\S]{0,300}must not include `--preferred`/i,
    );

    const exactCandidateCommands = [
      ...dispatch.matchAll(
        /`(oat project dispatch-ceiling resolve[^`\n]*--candidate-(?:model|effort)[^`\n]*)`/g,
      ),
    ].map((match) => match[1] ?? '');
    expect(exactCandidateCommands.length).toBeGreaterThan(0);
    for (const command of exactCandidateCommands) {
      expect(command).not.toContain('--preferred');
    }

    for (const line of dispatch
      .split('\n')
      .filter((candidate) => candidate.includes('--preferred'))) {
      expect(line).toMatch(/preferred/i);
      expect(line).not.toMatch(/candidate-(?:model|effort)/);
    }
  });

  it('defines the canonical shared Phase gate review setup after stable phase IDs', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );

    expect(shared).toMatch(/Shared Phase Gate Review Setup Contract/);
    expect(shared).toMatch(
      /after[\s\S]{0,160}stable phase IDs[\s\S]{0,240}before[\s\S]{0,160}plan artifact review/i,
    );
    expect(shared).toMatch(/explicit[\s\S]{0,80}`oat_phase_review_gate`/i);
    expect(shared).toMatch(
      /preserve the complete value[\s\S]{0,100}unchanged/i,
    );
    expect(shared).toMatch(
      /do not probe targets, prompt, or mutate the setting/i,
    );
    expect(shared).toContain('oat gate target list --json');
    expect(shared).toMatch(
      /explicitlyConfigured[\s\S]{0,160}enabled[\s\S]{0,160}available/,
    );
    expect(shared).toMatch(
      /explicitlyConfigured\s*===?\s*true[\s\S]{0,200}enabled\s*===?\s*true[\s\S]{0,200}available\s*===?\s*true/,
    );
  });

  it('defines append-ordered monotonic review events across lifecycle skills', async () => {
    const expectedVersions = [
      ['oat-project-plan-writing', '1.2.46'],
      ['oat-project-review-provide', '1.5.23'],
      ['oat-project-review-receive', '1.6.21'],
      ['oat-project-review-receive-remote', '1.5.9'],
      ['oat-project-implement', '2.3.34'],
      ['oat-project-pr-final', '1.6.23'],
      ['oat-project-pr-progress', '1.3.13'],
      ['oat-project-complete', '1.7.23'],
      ['oat-project-next', '1.1.11'],
    ] as const;

    for (const [skillName, expectedVersion] of expectedVersions) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(readDeclaredVersion(content), skillName).toBe(expectedVersion);
    }

    const planWriting = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    expect(planWriting).toMatch(/append-ordered review events/i);
    expect(planWriting).toMatch(/Scope.*Type.*Artifact.*event identity/is);
    expect(planWriting).toMatch(/unbound `pending` placeholder/i);
    expect(planWriting).toMatch(/must never move backward/i);

    const reviewProvide = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );
    expect(reviewProvide).toMatch(
      /claim[\s\S]{0,120}unbound `pending`[\s\S]{0,120}placeholder[\s\S]{0,300}append/i,
    );

    for (const skillName of [
      'oat-project-review-receive',
      'oat-project-review-receive-remote',
      'oat-project-implement',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(content, `${skillName} artifact identity`).toMatch(
        /artifact filename|artifact path/i,
      );
      expect(content, `${skillName} monotonic status`).toMatch(
        /(?:never|must not|do not) (?:move|regress|replace)[\s\S]{0,100}(?:backward|earlier|lower)/i,
      );
    }

    for (const skillName of [
      'oat-project-pr-final',
      'oat-project-complete',
      'oat-project-next',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(content, `${skillName} latest final event`).toMatch(
        /latest appended[\s\S]{0,120}Scope.*final.*Type.*code/is,
      );
    }

    const progressPr = await readRepoFile(
      '.agents/skills/oat-project-pr-progress/SKILL.md',
    );
    const statusCheck = progressPr.slice(
      progressPr.indexOf('### Step 3: Check Review Status'),
      progressPr.indexOf('### Step 4: Collect Scope Data'),
    );
    expect(statusCheck).toMatch(
      /latest appended[\s\S]{0,160}Scope.*pNN.*Type.*code/is,
    );
  });

  it('resolves active project reviews before considering historical results', async () => {
    const receive = await readRepoFile(
      '.agents/skills/oat-project-review-receive/SKILL.md',
    );
    const resolver = receive.slice(
      receive.indexOf('### Step 1: Locate Latest Review Artifact'),
      receive.indexOf('### Step 2: Parse Findings into Buckets'),
    );

    expect(readDeclaredVersion(receive)).toBe('1.6.21');
    expect(resolver).toContain(
      'oat review latest --project "$PROJECT_PATH" --actionable-project --json',
    );
    expect(resolver).toMatch(
      /active\/actionable project review[\s\S]{0,300}historical/i,
    );
    expect(resolver).toContain('oat review latest --json');
    expect(resolver).toMatch(/kind: "adhoc"[\s\S]{0,200}oat-review-receive/i);
  });

  it('confines final review status reads to the Reviews ledger', async () => {
    const fixture = [
      '# Plan',
      '',
      '## Reviews',
      '',
      '| Scope | Type | Status | Date | Artifact |',
      '| --- | --- | --- | --- | --- |',
      '| final | code | received | 2026-07-14 | reviews/first.md |',
      '| final | code | passed | 2026-07-15 | reviews/latest.md |',
      '',
      '## References',
      '',
      '| final | code | fixes_added | 2026-07-16 | example.md |',
    ].join('\n');
    const reviewsStart = fixture.indexOf('## Reviews');
    const reviewsEnd = fixture.indexOf('\n## ', reviewsStart + 1);
    const reviewsSection = fixture.slice(reviewsStart, reviewsEnd);
    const finalRows = reviewsSection
      .split('\n')
      .filter((line) => /^\|\s*final\s*\|\s*code\s*\|/.test(line));

    expect(finalRows.at(-1)).toContain('| passed |');
    expect(fixture.trimEnd().split('\n').at(-1)).toContain('| fixes_added |');

    for (const [name, path] of [
      ['completion', '.agents/skills/oat-project-complete/SKILL.md'],
      ['final PR', '.agents/skills/oat-project-pr-final/SKILL.md'],
      ['implementation closeout', implementSkillPath],
      ['next-step routing', '.agents/skills/oat-project-next/SKILL.md'],
    ] as const) {
      const content = await readRepoFile(path);
      expect(content, `${name} Reviews start`).toContain(
        '/^## Reviews[[:space:]]*$/',
      );
      expect(content, `${name} next level-two stop`).toContain(
        'in_reviews && /^##[[:space:]]/ { exit }',
      );
      expect(content, `${name} latest ledger event`).toMatch(
        /reviews_section[\s\S]{0,500}final[\s\S]{0,100}code[\s\S]{0,180}tail -1/i,
      );
    }

    const progressPr = await readRepoFile(
      '.agents/skills/oat-project-pr-progress/SKILL.md',
    );
    expect(progressPr, 'progress PR Reviews start').toContain(
      '/^## Reviews[[:space:]]*$/',
    );
    expect(progressPr, 'progress PR next level-two stop').toContain(
      'in_reviews && /^##[[:space:]]/ { exit }',
    );
    expect(progressPr, 'progress PR latest ledger event').toMatch(
      /reviews_section[\s\S]{0,500}phase[\s\S]{0,100}code[\s\S]{0,180}tail -1/i,
    );
  });

  it('validates every Reviews ledger artifact path before creating the final PR', async () => {
    const prFinal = await readRepoFile(
      '.agents/skills/oat-project-pr-final/SKILL.md',
    );

    const guardIndex = prFinal.indexOf(
      '**Ledger-path guard (both PR paths).**',
    );
    const syncedCreateIndex = prFinal.indexOf(
      'Push the code branch, then run `gh pr create`',
    );
    const nonSyncedCreateIndex = prFinal.indexOf(
      'gh pr create --base "$BASE_BRANCH"',
    );

    expect(guardIndex).toBeGreaterThanOrEqual(0);
    expect(syncedCreateIndex).toBeGreaterThanOrEqual(0);
    expect(nonSyncedCreateIndex).toBeGreaterThanOrEqual(0);
    // One block that both the synced and non-synced paths pass through, so
    // neither can create a PR from an unresolved ledger row.
    expect(syncedCreateIndex).toBeGreaterThan(guardIndex);
    expect(nonSyncedCreateIndex).toBeGreaterThan(guardIndex);

    const guardBlock = prFinal.slice(guardIndex, syncedCreateIndex);
    // Cells, not a textual grep of the section: grepping is what let a row
    // whose artifact path no longer resolves reach `gh pr create`.
    expect(prFinal).toContain(
      "Parse each row's Artifact cell rather than grepping the section as free text",
    );
    expect(guardBlock).toContain('header_cell == "artifact"');
    expect(guardBlock).toContain(
      'LEDGER_PROJECT_ROOT=$(cd -P "$PROJECT_PATH" 2>/dev/null && pwd -P)',
    );
    // Contained in the project, and a regular file.
    expect(guardBlock).toContain('"$LEDGER_PROJECT_ROOT"/*) ROW_CONTAINED=1');
    expect(guardBlock).toContain('[ ! -f "$ROW_RESOLVED" ]');
    expect(guardBlock).toContain('artifact resolves outside the project');
    // The `-` placeholder stays legal.
    expect(guardBlock).toContain(
      'if [ "$ROW_ARTIFACT" = "-" ]; then continue; fi',
    );
    // A named gate code plus the offending row's identity.
    expect(guardBlock).toContain(
      'PRFINAL-05: unresolved review-ledger artifact',
    );
    expect(guardBlock).toContain(
      'scope=$ROW_SCOPE type=$ROW_TYPE artifact=$ROW_ARTIFACT',
    );
    expect(guardBlock).toContain('exit 1');

    // Every failure mode fails closed: an unreadable or unparsable ledger and a
    // ledger the loop did not fully consume all stop, rather than reporting a
    // clean ledger by default.
    expect(guardBlock).toContain('if [ ! -r "$PROJECT_PATH/plan.md" ]; then');
    expect(guardBlock).toContain('cannot parse the review ledger');
    expect(guardBlock).toContain(
      '[ "$LEDGER_ROWS_SEEN" -ne "$LEDGER_ROW_COUNT" ]',
    );
    // A symlink chain that outruns the hop limit is rejected instead of being
    // containment-checked on its unresolved in-project pathname.
    expect(guardBlock).toContain(
      'artifact symlink chain does not resolve within 16 hops',
    );
    // Alignment colons are valid separator syntax, and a separator is
    // recognized by the shape of every cell, not just the first.
    expect(guardBlock).toContain('if ($i !~ /^:?-+:?$/) is_separator = 0');
    expect(guardBlock).toContain('is_separator { next }');
    // Physical traversal: a logical `cd` collapses `symlink/..` before
    // `pwd -P`, which validates a different file than the one published.
    expect(guardBlock).toContain('cd -P "$PROJECT_PATH"');
    expect(guardBlock).toContain('cd -P "$(dirname "$ROW_TARGET")"');
    expect(guardBlock).not.toMatch(/\bcd "\$\(dirname/);
    // An unreadable row stops instead of being skipped.
    expect(guardBlock).toContain(
      'unsupported review-ledger row (a row must start with |)',
    );
    // The ledger is the table rows of the section: fenced examples and
    // blockquoted placeholder rows are notes, not events.
    expect(guardBlock).toContain('in_fence = 1');
    expect(guardBlock).toContain('/^[[:space:]]*>/ { next }');
    // Columns are split on `|`, so an escaped `\|` shifted `artifact_column`
    // onto a neighbouring cell and, on a `-` placeholder, skipped the row in
    // silence. No ledger value needs a literal pipe, so both the header and
    // the row stop rather than being reinterpreted: unescaping instead would
    // merge two cells and could turn a previously rejected artifact into an
    // accepted `-`, or hide a whole table by merging its header cells.
    expect(guardBlock).toContain('index(escaped_pipe_row, "\\\\|") > 0');
    expect(guardBlock).toContain(
      'PRFINAL-05: review-ledger table header contains an escaped |',
    );
    expect(guardBlock).toContain(
      'PRFINAL-05: unsupported review-ledger row (an escaped | cannot be assigned to a column)',
    );
    // The header stop is decided before the header's columns are read.
    expect(
      guardBlock.indexOf('index(escaped_pipe_row, "\\\\|") > 0'),
    ).toBeLessThan(
      guardBlock.indexOf('if (header_cell == "scope") scope_column = i'),
    );
    // The guard scans exactly the rows Step 2 reads: same level-two
    // boundary, so no subsection can hide a row from validation.
    expect(guardBlock).toContain('/^##[[:space:]]/ { exit }');
    // A fence closes only on a matching marker at least as long as its
    // opener; tilde fences count.
    expect(guardBlock).toContain('close_length >= fence_length');
    // Header detection keys on the Scope column: a row whose Type is
    // `artifact` is an event, not a header.
    // Each header re-establishes its own columns, and only a table whose
    // header carries the ledger signature contributes events.
    expect(guardBlock).toContain('artifact_column = 0');
    expect(guardBlock).toContain('!in_ledger_table { next }');
    // A lexically normalized path never stands in for an existing file.
    expect(guardBlock).toContain('ROW_MATERIALIZED=0');
    expect(guardBlock).toContain('elif [ "$ROW_MATERIALIZED" -eq 0 ]; then');
    // Local-only acceptance is scoped to the archive location, never to git's
    // opinion about the tree: `.gitignore` ignores `local`, `synced`, and
    // `archived` projects entirely, so ignore state cannot decide this.
    expect(guardBlock).not.toContain('git check-ignore');
    expect(guardBlock).toContain('"$LEDGER_ARCHIVE_DIR"/*) ;;');
    // Only a checkout that never materialized `reviews/archived/` excuses an
    // absent archived artifact; once the directory exists, a missing file
    // there is an interrupted archive and stops.
    expect(guardBlock).toContain('if [ -d "$LEDGER_ARCHIVE_DIR" ]; then');
    expect(guardBlock).toContain(
      'reviews/archived/ was never materialized in this checkout',
    );
    // `[ ! -d ]` is also true for a regular file and for a dangling symlink,
    // so keying the excuse on it re-opened the dangling row this gate exists
    // to catch. Absent means absent — `-e` alone still misses a dangling
    // symlink — and any other non-directory at that path stops.
    expect(guardBlock).toContain(
      '[ -e "$LEDGER_ARCHIVE_DIR" ] || [ -L "$LEDGER_ARCHIVE_DIR" ]',
    );
    expect(guardBlock).toContain('LEDGER_ABSENT_CLASS=not-a-directory');
    expect(guardBlock).toContain(
      'ROW_REASON="reviews/archived exists but is not a directory"',
    );
    expect(guardBlock).not.toContain(
      'if [ ! -d "$LEDGER_PROJECT_ROOT/reviews/archived" ]; then',
    );
    // Containment is decided before that acceptance.
    expect(
      guardBlock.indexOf('artifact resolves outside the project'),
    ).toBeLessThan(
      guardBlock.indexOf('classify_absent_ledger_artifact "$ROW_RESOLVED"'),
    );
    // The ledger table is recognized by its header, emphasis stripped, with
    // every column derived from it; a section with rows but no recognizable
    // ledger header, or an unclosed fence, stops instead of validating nothing.
    expect(guardBlock).toContain('gsub(/[*_`]/, "", header_cell)');
    expect(guardBlock).toContain(
      'in_ledger_table = (scope_column > 0 && type_column > 0 && artifact_column > 0)',
    );
    expect(guardBlock).toContain(
      'PRFINAL-05: unrecognized review-ledger header',
    );
    expect(guardBlock).toContain('PRFINAL-05: unclosed fenced block');
    expect(guardBlock).toContain('if (saw_table && !recognized_ledger)');
    // A plan whose ledger is not under an exact `## Reviews` heading left the
    // table state untouched, so the guard exited 0 having checked no row. A
    // section the guard cannot find is the same silent full skip as a header
    // it cannot recognize.
    expect(guardBlock).toContain('if (!in_reviews)');
    expect(guardBlock).toContain(
      'PRFINAL-05: no ## Reviews section; the review ledger was never scanned',
    );
    // A ledger-shaped table with no Artifact column stops on its own terms,
    // rather than being excused because an earlier table was recognized.
    expect(guardBlock).toContain(
      'PRFINAL-05: review-ledger table has no Artifact column',
    );
    // A header may omit its trailing pipe.
    expect(guardBlock).toContain('last_cell = ($NF == "") ? NF - 1 : NF');
    // Only balanced Markdown wrappers come off an artifact cell.
    expect(guardBlock).toContain('while (unwrapping)');
    // An unresolved path is contained only if its deepest existing directory
    // resolves physically inside the project.
    expect(guardBlock).toContain(
      'ROW_ANCESTOR_REAL=$(cd -P "$ROW_ANCESTOR" 2>/dev/null && pwd -P)',
    );

    // The gate code is registered rather than invented.
    const contract = await readRepoFile('.agents/docs/autonomy-contract.md');
    expect(contract).toMatch(
      /\|\s*PRFINAL-05\s*\|\s*`oat-project-pr-final`\s*\|\s*Unresolved review-ledger artifact path\s*\|/,
    );

    // The guard is a new block; Step 2's pinned ledger read is not where it
    // lives.
    const stepTwo = prFinal.slice(
      prFinal.indexOf('### Step 2: Check Final Review Status'),
      prFinal.indexOf('### Step 3: Collect Project Summary'),
    );
    expect(stepTwo).not.toContain('PRFINAL-05');
    expect(stepTwo).toContain('/^## Reviews[[:space:]]*$/');
    expect(stepTwo).toContain('in_reviews && /^##[[:space:]]/ { exit }');
  });

  it('keeps the task-scope vocabulary distinct from the severity tiers', async () => {
    const receive = await readRepoFile(
      '.agents/skills/oat-project-review-receive/SKILL.md',
    );

    // Task scope (Large/Moderate/Minor/Negligible) is a separate vocabulary
    // from the review severity tiers. A severity rename must not reach it, so
    // these assertions fail loudly if a future sweep replaces `Minor` here.
    expect(receive).toMatch(
      /Task Scope \(`Large` \| `Moderate` \| `Minor` \| `Negligible`\)/,
    );
    expect(receive).toMatch(
      /Task Scope: \{Large \| Moderate \| Minor \| Negligible\}/,
    );
    expect(receive).toMatch(
      /Task Scope` line using: `Large`, `Moderate`, `Minor`, or `Negligible`/,
    );
    expect(receive).toMatch(/`Minor`: small localized code\/test\/doc change/);
    expect(receive).toMatch(/`Negligible`\/`Minor`-scope/);

    // No severity tier may leak into the task-scope declarations.
    expect(receive).not.toMatch(/Task Scope[^\n]*`Low`/);
    expect(receive).not.toMatch(/Task Scope[^\n]*`High`/);
  });

  it('resolves collision-free archive identity before receive mutations', async () => {
    const receive = await readRepoFile(
      '.agents/skills/oat-project-review-receive/SKILL.md',
    );
    const marker = 'SOURCE_REVIEW_FILENAME=$(basename "$REVIEW_PATH")';
    const markerIndex = receive.indexOf(marker);
    if (markerIndex === -1) {
      throw new Error('archive identity setup marker is missing');
    }
    const scriptStart =
      receive.lastIndexOf('```bash', markerIndex) + '```bash\n'.length;
    const scriptEnd = receive.indexOf('\n```', markerIndex);
    const archiveSetup = receive.slice(scriptStart, scriptEnd);

    const root = await mkdtemp(join(tmpdir(), 'oat-review-archive-'));
    tempDirs.push(root);
    const projectPath = join(root, '.oat', 'projects', 'shared', 'demo');
    const reviewPath = join(projectPath, 'reviews', 'final-review.md');
    const occupiedPath = join(
      projectPath,
      'reviews',
      'archived',
      'final-review.md',
    );
    await mkdir(join(projectPath, 'reviews', 'archived'), { recursive: true });
    await writeFile(reviewPath, '# active review\n', 'utf8');
    await writeFile(occupiedPath, '# occupied archive\n', 'utf8');

    const { stdout } = await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${archiveSetup}\nprintf '%s\\n%s\\n' "$REVIEW_FILENAME" "$ARCHIVED_REVIEW_PATH"`,
      ],
      {
        env: {
          ...process.env,
          PROJECT_PATH: projectPath,
          REVIEW_PATH: reviewPath,
        },
      },
    );
    const [finalBasename, finalPath] = stdout.trim().split('\n');

    expect(finalBasename).not.toBe('final-review.md');
    expect(finalPath).toBe(
      join(projectPath, 'reviews', 'archived', finalBasename ?? ''),
    );

    const codePath = receive.slice(
      receive.indexOf('### Step 6: Update Plan.md'),
      receive.indexOf('### Step 8: Check Review Cycle Count'),
    );
    const artifactPath = receive.slice(
      receive.indexOf(
        '### Step 10A: Route to Next Action for Artifact Reviews',
      ),
      receive.indexOf('### Step 11: Output Summary'),
    );
    const summary = receive.slice(
      receive.indexOf('### Step 11: Output Summary'),
      receive.indexOf('## Re-Review Scoping'),
    );

    for (const [name, section] of [
      ['code review', codePath],
      ['artifact review', artifactPath],
    ] as const) {
      expect(section, `${name} final basename`).toContain('REVIEW_FILENAME');
      expect(section, `${name} resolved destination`).toContain(
        'ARCHIVED_REVIEW_PATH',
      );
      expect(section, `${name} no late rename`).not.toMatch(
        /append a timestamp suffix before moving/i,
      );
    }
    expect(summary).toContain('REVIEW_FILENAME');
  });

  it('records clean remote receives as atomic event-distinct artifacts', async () => {
    const remoteReceive = await readRepoFile(
      '.agents/skills/oat-project-review-receive-remote/SKILL.md',
    );
    const cleanPath = remoteReceive.slice(
      remoteReceive.indexOf('If no unresolved comments:'),
      remoteReceive.indexOf('### Step 3:'),
    );

    expect(cleanPath).toMatch(/remote-pr-<N>-review-YYYY-MM-DDTHHMMSSZ\.md/i);
    expect(cleanPath).toMatch(
      /event identity[\s\S]{0,100}`Scope`[\s\S]{0,60}`Type`[\s\S]{0,60}artifact filename/i,
    );
    expect(cleanPath).toMatch(/unbound `pending` placeholder/i);
    expect(cleanPath).toMatch(/otherwise append/i);
    expect(cleanPath).toMatch(
      /publish `plan\.md` and the clean review artifact atomically/i,
    );
    expect(cleanPath).not.toMatch(
      /update `plan\.md` review row for scoped entry/i,
    );
    expect(cleanPath).toMatch(/reviews\/archived/);
    expect(cleanPath).toMatch(/consumed/i);

    const artifactPath = remoteReceive.slice(
      remoteReceive.indexOf('### Step 6: Update Project Artifacts'),
      remoteReceive.indexOf('### Step 7: Enforce Review Cycle Limit'),
    );
    expect(artifactPath).toMatch(/reviews\/archived/);
    expect(artifactPath).toMatch(/passed.*fixes_added|fixes_added.*passed/is);
  });

  it('defines canonical Phase gate review choices and stable phase serialization', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );

    expect(shared).toMatch(/all phases/i);
    expect(shared).toMatch(/selected phases/i);
    expect(shared).toMatch(/disabled/i);
    expect(shared).toMatch(
      /oat_phase_review_gate:[\s\S]{0,180}enabled:\s*true[\s\S]{0,180}phases:\s*\[\][\s\S]{0,180}review_type:\s*code[\s\S]{0,180}exit_nonzero_on:\s*high/,
    );
    expect(shared).toMatch(
      /selected phase IDs[\s\S]{0,220}(?:actual|known|stable) phase IDs[\s\S]{0,220}plan order/i,
    );
    expect(shared).toMatch(/independent[\s\S]{0,180}HiLL checkpoints/i);
    expect(shared).toMatch(
      /never[\s\S]{0,160}(?:provider|model)[\s\S]{0,160}--target|must not[\s\S]{0,160}--target/i,
    );
  });

  it('requires unambiguous cross-runtime phase gate review prompts', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const sharedChoice = shared.slice(
      shared.indexOf('### 3. Offer the canonical choice'),
      shared.indexOf('### 4. Handle non-interactive planning'),
    );

    expect(sharedChoice).toMatch(/cross-runtime phase gate review/i);
    expect(sharedChoice).toMatch(
      /built-in per-phase root reviews[\s\S]{0,180}final review[\s\S]{0,180}run regardless/i,
    );
    expect(sharedChoice).not.toMatch(/^\d+\..*\(Recommended\)/im);

    for (const [skillName, nextHeading] of [
      ['oat-project-plan', '### Step 12.5:'],
      ['oat-project-quick-start', '### Step 3.6:'],
    ] as const) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      const promptContract = content.slice(
        content.indexOf('Phase Gate Review Setup'),
        content.indexOf(nextHeading),
      );
      expect(promptContract, `${skillName} mechanism name`).toMatch(
        /cross-runtime phase gate review/i,
      );
      expect(promptContract, `${skillName} invariant reviews`).toMatch(
        /built-in per-phase root reviews[\s\S]{0,180}final review[\s\S]{0,180}run regardless/i,
      );
      expect(promptContract, `${skillName} no bare recommendation`).not.toMatch(
        /^\d+\..*\(Recommended\)/im,
      );
    }
  });

  it('keeps Phase gate review disabled when setup cannot make an interactive choice', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );

    expect(shared).toMatch(
      /probe fail[\s\S]{0,260}Phase gate review remains disabled/i,
    );
    expect(shared).toMatch(
      /no qualifying target[\s\S]{0,260}Phase gate review remains disabled/i,
    );
    expect(shared).toMatch(
      /non-interactive[\s\S]{0,320}Phase gate review remains disabled/i,
    );
    expect(shared).toMatch(
      /(?:declines|chooses disabled)[\s\S]{0,260}Phase gate review remains disabled/i,
    );
    expect(shared).toMatch(/Warning: Phase gate review target probe failed/);
    expect(shared).toMatch(/Phase gate review: disabled/);
    expect(shared).toMatch(/do not invent enablement/i);
  });

  it('routes every workflow review through exact roles or pinned fresh children', async () => {
    for (const skillName of [
      'oat-project-implement',
      'oat-project-review-provide',
    ]) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(content, `${skillName} exact role`).toMatch(
        /exact registered.*(?:role|variant)/i,
      );
      expect(content, `${skillName} fresh child`).toMatch(/fresh Codex child/i);
      expect(content, `${skillName} explicit controls`).toMatch(
        /explicit\s+model.*reasoning\s+effort.*canonical\s+role\s+instructions/is,
      );
      expect(content, `${skillName} no managed base fallback`).toMatch(
        /never.*managed base role|managed base role.*forbidden/i,
      );
      expect(content, `${skillName} no reload dependency`).toMatch(
        /must not require[\s\S]*restart.*hot reload/i,
      );
    }
  });

  it('rejects unpinned managed Codex availability and timeout fallbacks', async () => {
    const planWriting = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const reviewProvide = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );

    for (const [skillName, content] of [
      ['oat-project-plan-writing', planWriting],
      ['oat-project-implement', implement],
      ['oat-project-review-provide', reviewProvide],
    ] as const) {
      expect(content, `${skillName} concrete Codex target`).toMatch(
        /concrete managed Codex target/i,
      );
      expect(content, `${skillName} target-first precedence`).toMatch(
        /(?:before|takes precedence)[\s\S]{0,220}(?:tier|availability)/i,
      );
      expect(content, `${skillName} unavailable-role route`).toMatch(
        /(?:unavailable|cannot select|native role-selection rejection)[\s\S]{0,500}fresh Codex child[\s\S]{0,500}(?:block|fail closed)/i,
      );
      expect(content, `${skillName} inline control guard`).toMatch(
        /inline[\s\S]{0,300}verified equivalent current-host[\s\S]{0,300}(?:model|controls)/i,
      );
    }

    expect(planWriting).not.toMatch(
      /Tier 1 is unavailable or declined,\s*run the same reviewer prompt inline/i,
    );
    expect(planWriting).not.toMatch(/lowest available tier\/model\/effort/i);

    expect(implement).not.toMatch(
      /If Tier 2 is selected,[\s\S]{0,240}Execute that process yourself/i,
    );
    expect(implement).not.toMatch(
      /reviewer still does not conclude,[\s\S]{0,180}perform the review inline/i,
    );
    expect(implement).not.toMatch(
      /degrade the (?:entire|whole) group to sequential inline execution/i,
    );

    expect(reviewProvide).not.toMatch(
      /If subagent dispatch is unavailable,\s*run the review inline/i,
    );
    expect(reviewProvide).not.toMatch(/If explicit role pinning is desired/i);
    expect(reviewProvide).not.toMatch(/optionally pin `agent_type`/i);
    expect(reviewProvide).not.toMatch(
      /REVIEW_INVOCATION=gate[\s\S]{0,220}use \*\*Tier 3\*\* inline/i,
    );
    expect(reviewProvide).not.toMatch(
      /REVIEW_INVOCATION=gate[\s\S]{0,220}run Tier 3 inline instead/i,
    );
  });

  it('keeps planning artifact reviews inherited and accepted launches terminal', async () => {
    const callers = [
      [
        'spec-driven plan',
        await readRepoFile('.agents/skills/oat-project-plan/SKILL.md'),
      ],
      [
        'quick-start plan',
        await readRepoFile('.agents/skills/oat-project-quick-start/SKILL.md'),
      ],
      [
        'import-plan',
        await readRepoFile('.agents/skills/oat-project-import-plan/SKILL.md'),
      ],
    ] as const;

    for (const [name, content] of callers) {
      expect(content, `${name} inherits by default`).toMatch(
        /planning parent[\s\S]{0,120}deliberate inheritance[\s\S]{0,80}default/i,
      );
      expect(content, `${name} bounds managed exception`).toMatch(
        /unknown or below[\s\S]{0,120}reviewer ceiling/i,
      );
      expect(content, `${name} tries exact native Codex first`).toMatch(
        /Codex[\s\S]{0,180}exact native `agent_type`/i,
      );
      expect(content, `${name} gates another Codex route`).toContain(
        'recorded actual pre-start',
      );
      expect(content, `${name} permits pinned child after rejection`).toMatch(
        /rejection permits a fresh[\s\S]{0,40}child pinned/i,
      );
      expect(content, `${name} accepted terminality`).toContain(
        'After acceptance',
      );
      expect(content, `${name} continues accepted handle`).toContain(
        'existing reviewer',
      );
      expect(content, `${name} blocks terminal timeout`).toMatch(
        /terminal timeout[\s\S]{0,120}(?:blocks|escalates)[\s\S]{0,120}without another launch/i,
      );
      expect(content, `${name} limits replacement`).toMatch(
        /Replacement eligibility[\s\S]{0,120}pre-start rejection/i,
      );
      expect(content, `${name} no unconditional tier fallback`).not.toMatch(
        /Tier 2 inline fallback otherwise/i,
      );
      expect(content, `${name} no accepted timeout retry`).not.toMatch(
        /timeout[\s\S]{0,240}retry the same exact role or pinned child/i,
      );
    }
  });

  it('binds concrete managed reviewer controls across provider invocations', async () => {
    const planWriting = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const reviewProvide = await readRepoFile(
      '.agents/skills/oat-project-review-provide/SKILL.md',
    );
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const artifactReview = planWriting.slice(
      planWriting.indexOf('## Managed Dispatch Readiness and Review Contract'),
      planWriting.indexOf('## Shared Phase-Review Setup Contract'),
    );
    const projectReview = reviewProvide.slice(
      reviewProvide.indexOf(
        '**Step 6.0: Resolve the managed reviewer target**',
      ),
      reviewProvide.indexOf('### Step 7: Determine Review Artifact Path'),
    );
    const phaseReview = implement.slice(
      implement.indexOf('### Per-Phase Review'),
      implement.indexOf('### Optional External Phase Review Gate'),
    );
    const finalReview = implement.slice(
      implement.indexOf('**Workflow preference check (before prompting):**'),
      implement.indexOf('**Fresh-session guidance block'),
    );

    for (const [name, content] of [
      ['artifact review', artifactReview],
      ['project review', projectReview],
      ['phase review', phaseReview],
      ['final review', finalReview],
    ] as const) {
      expect(content, `${name} Claude payload`).toContain(
        'providers.claude.dispatchArgs.model',
      );
      expect(content, `${name} Cursor payload`).toContain(
        'providers.cursor.dispatchArgs.variant',
      );
      expect(content, `${name} actual dispatch control`).toMatch(
        /actual\s+(?:(?:provider|host)\s+)?invocation[\s\S]{0,320}(?:model|variant|dispatchArgs\.(?:model|variant))/i,
      );
      if (name === 'phase review') {
        expect(content, `${name} accepted handle`).toMatch(
          /after acceptance[\s\S]{0,180}accepted reviewer\s+handle/i,
        );
        expect(content, `${name} no replacement`).toMatch(
          /never a\s+reason to replace an accepted reviewer/i,
        );
      } else {
        expect(content, `${name} target-preserving retry`).toMatch(
          /(?:timeout|retry|re-dispatch)[\s\S]{0,500}(?:same|exact)[\s\S]{0,300}(?:model|payload|dispatch argument)/i,
        );
      }
      expect(content, `${name} unsupported model binding`).toMatch(
        /(?:cannot|unable to) (?:apply|pass|bind)[\s\S]{0,280}(?:fail closed|block)/i,
      );
    }

    const configuration = await readRepoFile(
      'apps/oat-docs/docs/reference/configuration.md',
    );
    for (const model of [
      'gpt-5.6-luna-high',
      'gpt-5.6-terra-high',
      'gemini-4-hydrogen-medium',
      'gemini-4-neon-high',
    ]) {
      expect(planWriting, `artifact contract includes ${model}`).toContain(
        model,
      );
    }
    for (const model of [
      'gpt-5.6-luna-high',
      'gpt-5.6-terra-high',
      'gpt-5.6-sol-high',
      'gpt-5.6-sol-max',
    ]) {
      expect(configuration, `configuration preserves ${model}`).toContain(
        model,
      );
    }

    const lifecycle = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/lifecycle.md',
    );
    const artifacts = await readRepoFile(
      'apps/oat-docs/docs/reference/project-artifacts.md',
    );
    for (const [name, content] of [
      ['lifecycle', lifecycle],
      ['artifacts', artifacts],
      ['configuration', configuration],
    ] as const) {
      expect(content, `${name} target-preserving Tier 2`).toMatch(
        /Tier 2[\s\S]{0,600}target-preserving/i,
      );
      expect(content, `${name} guarded inline`).toMatch(
        /inline[\s\S]{0,360}verified equivalent[\s\S]{0,260}(?:inherit|managed-uncapped|base-role)/i,
      );
    }
  });

  it('covers spec, quick, import, and provider-plan-via-import planning paths', async () => {
    const plan = await readRepoFile('.agents/skills/oat-project-plan/SKILL.md');
    const quick = await readRepoFile(
      '.agents/skills/oat-project-quick-start/SKILL.md',
    );
    const imported = await readRepoFile(
      '.agents/skills/oat-project-import-plan/SKILL.md',
    );

    expect(plan).toMatch(/spec-driven/i);
    expect(quick).toMatch(/quick/i);
    expect(imported).toMatch(/provider-plan-via-import/i);
    expect(imported).toMatch(/provider plan[\s\S]*inherits.*import/i);
  });

  it('invokes shared Phase gate review setup before artifact review in every plan path', async () => {
    const paths = [
      {
        name: 'spec-driven',
        content: await readRepoFile('.agents/skills/oat-project-plan/SKILL.md'),
        stableMarker: '### Step 10.1: Keep Reviews Table Rows',
        reviewMarker: '### Step 12.5: Run Plan Artifact Review Loop',
      },
      {
        name: 'quick-start',
        content: await readRepoFile(
          '.agents/skills/oat-project-quick-start/SKILL.md',
        ),
        stableMarker: '### Step 3: Generate Plan Directly',
        reviewMarker: '### Step 3.6: Run Plan Artifact Review Loop',
      },
      {
        name: 'import-plan',
        content: await readRepoFile(
          '.agents/skills/oat-project-import-plan/SKILL.md',
        ),
        stableMarker: '### Step 3: Normalize Into Canonical OAT plan.md',
        reviewMarker:
          '### Step 4.5: Run Import-Aware Plan Artifact Review Loop',
      },
    ];

    for (const { name, content, stableMarker, reviewMarker } of paths) {
      const stableIndex = content.indexOf(stableMarker);
      const setupOffset = content
        .slice(stableIndex)
        .search(/Shared Phase Gate Review\s+Setup\s+Contract/);
      const setupIndex =
        setupOffset < 0 || stableIndex < 0 ? -1 : stableIndex + setupOffset;
      const reviewIndex = content.indexOf(reviewMarker);

      expect(stableIndex, `${name} stable phase IDs`).toBeGreaterThanOrEqual(0);
      expect(setupIndex, `${name} setup invocation`).toBeGreaterThan(
        stableIndex,
      );
      expect(reviewIndex, `${name} artifact review`).toBeGreaterThan(
        setupIndex,
      );
      expect(content, `${name} explicit preservation`).toMatch(
        /explicit `oat_phase_review_gate`[\s\S]{0,260}(?:without|do not)[\s\S]{0,160}(?:probe|prompt|mutat)/i,
      );
      expect(content, `${name} disabled fallback`).toMatch(
        /(?:probe fails|no target qualifies|user declines)[\s\S]{0,320}(?:disabled|do not add)/i,
      );
      expect(content, `${name} HiLL independence`).toMatch(
        /Phase gate review setup[\s\S]{0,320}independent[\s\S]{0,160}HiLL/i,
      );
      expect(content, `${name} target neutrality`).toMatch(
        /Phase gate review setup[\s\S]{0,480}(?:must not|do not)[\s\S]{0,100}--target/i,
      );
    }
  });

  it('preserves complete explicit Phase gate review settings across every plan rewrite', async () => {
    const paths = [
      {
        name: 'spec-driven overwrite',
        content: await readRepoFile('.agents/skills/oat-project-plan/SKILL.md'),
        snapshotMarker:
          '### Step 4.9: Snapshot Explicit Phase-Review Setting Before Plan Overwrite',
        rewriteMarker:
          '**Overwrite**: replace with a fresh copy of the template',
        setupMarker: '### Step 12.25: Configure Optional Phase Gate Review',
      },
      {
        name: 'quick-start',
        content: await readRepoFile(
          '.agents/skills/oat-project-quick-start/SKILL.md',
        ),
        snapshotMarker:
          '### Step 2.9: Snapshot Explicit Phase-Review Setting Before Plan Rewrite',
        rewriteMarker:
          'Create/update `"$PROJECT_PATH/plan.md"` from the plan template.',
        setupMarker: '### Step 3.55: Configure Optional Phase Gate Review',
      },
      {
        name: 'import-plan',
        content: await readRepoFile(
          '.agents/skills/oat-project-import-plan/SKILL.md',
        ),
        snapshotMarker:
          '### Step 2.5: Snapshot Explicit Phase-Review Setting Before Plan Normalization',
        rewriteMarker:
          'Create/update `"$PROJECT_PATH/plan.md"` using the plan template',
        setupMarker: '### Step 4.25: Configure Optional Phase Gate Review',
      },
    ];

    for (const {
      name,
      content,
      snapshotMarker,
      rewriteMarker,
      setupMarker,
    } of paths) {
      const snapshotIndex = content.indexOf(snapshotMarker);
      const rewriteIndex = content.indexOf(rewriteMarker);
      const setupIndex = content.indexOf(setupMarker);
      const restoreIndex = content.indexOf(
        'Restore the exact snapshot into the resulting `plan.md` frontmatter',
      );

      expect(
        snapshotIndex,
        `${name} snapshot instruction`,
      ).toBeGreaterThanOrEqual(0);
      expect(rewriteIndex, `${name} rewrite boundary`).toBeGreaterThan(
        snapshotIndex,
      );
      expect(restoreIndex, `${name} restore after rewrite`).toBeGreaterThan(
        rewriteIndex,
      );
      expect(setupIndex, `${name} restore before setup`).toBeGreaterThan(
        restoreIndex,
      );

      const preservationContract = content.slice(snapshotIndex, setupIndex);
      expect(preservationContract, `${name} key-presence snapshot`).toMatch(
        /key presence/i,
      );
      expect(preservationContract, `${name} complete-value snapshot`).toMatch(
        /complete explicit value/i,
      );
      expect(
        preservationContract,
        `${name} presence is not truthiness`,
      ).toMatch(
        /presence[\s\S]{0,120}(?:not truthiness|regardless of validity)/i,
      );
      expect(preservationContract, `${name} complete value cases`).toMatch(
        /enabled[\s\S]{0,80}disabled[\s\S]{0,80}selected-phase[\s\S]{0,80}`null`[\s\S]{0,80}malformed/i,
      );
      expect(preservationContract, `${name} no explicit re-probe`).toMatch(
        /explicit presence[\s\S]{0,180}(?:must not|do not)[\s\S]{0,100}(?:probe|re-prompt)/i,
      );
      expect(preservationContract, `${name} absent key stays absent`).toMatch(
        /key was absent[\s\S]{0,300}do not\s+invent/i,
      );
    }

    expect(paths[0].content).toMatch(/overwrite[\s\S]{0,220}exact snapshot/i);
    expect(paths[1].content).toMatch(/resumed explicit value/i);
    expect(paths[2].content).toMatch(
      /resumed[\s\S]{0,120}imported[\s\S]{0,180}complete explicit value/i,
    );
  });

  it('makes provider native plan mode inherit phase-review setup from import', async () => {
    const imported = await readRepoFile(
      '.agents/skills/oat-project-import-plan/SKILL.md',
    );

    expect(imported).toMatch(
      /provider-plan-via-import[\s\S]{0,500}Shared Phase Gate Review\s+Setup\s+Contract/i,
    );
    expect(imported).toMatch(
      /provider native plan mode[\s\S]{0,300}(?:inherits|uses)[\s\S]{0,220}(?:same|import)/i,
    );
    expect(imported).toMatch(
      /resumed\s+or\s+imported\s+explicit[\s\S]{0,220}(?:without|do not)[\s\S]{0,120}(?:re-prompt|prompt)/i,
    );
  });

  it('keeps quick and imported plans non-ready until review disposition is durable', async () => {
    const quick = await readRepoFile(
      '.agents/skills/oat-project-quick-start/SKILL.md',
    );
    const imported = await readRepoFile(
      '.agents/skills/oat-project-import-plan/SKILL.md',
    );
    const next = await readRepoFile('.agents/skills/oat-project-next/SKILL.md');

    const paths = [
      {
        name: 'quick-start',
        content: quick,
        draftStart: '### Step 3: Generate Plan Directly',
        reviewStart: '### Step 3.6: Run Plan Artifact Review Loop',
        completionEnd: '### Step 4: Sync Project State',
      },
      {
        name: 'import-plan',
        content: imported,
        draftStart: '### Step 4: Update Plan Metadata',
        reviewStart: '### Step 4.5: Run Import-Aware Plan Artifact Review Loop',
        completionEnd: '### Step 5: Update Project State',
      },
    ] as const;

    for (const {
      name,
      content,
      draftStart,
      reviewStart,
      completionEnd,
    } of paths) {
      const draftStartIndex = content.indexOf(draftStart);
      const reviewStartIndex = content.indexOf(reviewStart);
      const completionEndIndex = content.indexOf(
        completionEnd,
        reviewStartIndex,
      );
      const draft = content.slice(draftStartIndex, reviewStartIndex);
      const completion = content.slice(reviewStartIndex, completionEndIndex);

      expect(draftStartIndex, `${name} draft boundary`).toBeGreaterThanOrEqual(
        0,
      );
      expect(reviewStartIndex, `${name} review boundary`).toBeGreaterThan(
        draftStartIndex,
      );
      expect(completionEndIndex, `${name} completion boundary`).toBeGreaterThan(
        reviewStartIndex,
      );
      expect(draft, `${name} draft status`).toContain(
        '`oat_status: in_progress`',
      );
      expect(draft, `${name} draft readiness`).toContain(
        '`oat_ready_for: null`',
      );
      expect(draft, `${name} current-phase marker`).toContain(
        '`oat_template: true`',
      );
      expect(draft, `${name} interrupted routing`).toMatch(
        /oat-project-next[\s\S]{0,260}(?:current|same)[\s\S]{0,120}(?:plan|planning)[\s\S]{0,180}(?:must not|cannot)[\s\S]{0,120}(?:implement|advance)/i,
      );

      const outcomeIndex = completion.search(
        /durably record[\s\S]{0,160}(?:review (?:outcome|disposition)|explicit skip)/i,
      );
      const readyIndex = completion.indexOf(
        '`oat_ready_for: oat-project-implement`',
        outcomeIndex,
      );
      const completeIndex = completion.indexOf(
        '`oat_status: complete`',
        outcomeIndex,
      );
      const nonTemplateIndex = completion.indexOf(
        '`oat_template: false`',
        outcomeIndex,
      );

      expect(
        outcomeIndex,
        `${name} durable review disposition`,
      ).toBeGreaterThanOrEqual(0);
      expect(readyIndex, `${name} final readiness`).toBeGreaterThan(
        outcomeIndex,
      );
      expect(completeIndex, `${name} final status`).toBeGreaterThan(
        outcomeIndex,
      );
      expect(nonTemplateIndex, `${name} final template marker`).toBeGreaterThan(
        outcomeIndex,
      );
      expect(completion, `${name} no output-only disposition`).toMatch(
        /(?:review row|Reviews section)[\s\S]{0,260}plan\.md/i,
      );
    }

    expect(next).toMatch(
      /oat_template\s*==\s*true[\s\S]{0,220}(?:CURRENT|current) phase/i,
    );
    expect(imported).toMatch(
      /provider-plan-via-import[\s\S]{0,520}inherits[\s\S]{0,220}(?:readiness|completion)[\s\S]{0,220}(?:review|disposition)/i,
    );
  });

  it('routes interrupted tier-3 plans to their mode-specific planning workflow', async () => {
    const next = await readRepoFile('.agents/skills/oat-project-next/SKILL.md');
    const specTable = next.slice(
      next.indexOf('**Spec-Driven Mode**'),
      next.indexOf('**Quick Mode:**'),
    );
    const quickTable = next.slice(
      next.indexOf('**Quick Mode:**'),
      next.indexOf('**Import Mode:**'),
    );
    const importTable = next.slice(
      next.indexOf('**Import Mode:**'),
      next.indexOf('**Lite Mode:**'),
    );
    const liteTable = next.slice(
      next.indexOf('**Lite Mode:**'),
      next.indexOf('### Step 4:'),
    );
    const planTier3Row = (table: string): string | undefined =>
      table
        .split('\n')
        .find(
          (line) =>
            line.includes('| plan') &&
            line.includes('| in_progress') &&
            line.includes('| tier 3'),
        );

    expect(next).toMatch(
      /\*\*Tier 3 \(Template\/Empty\):\*\*[\s\S]{0,220}`oat_template == true`/,
    );
    expect(planTier3Row(quickTable)).toContain('`oat-project-quick-start`');
    expect(planTier3Row(specTable)).toContain('`oat-project-plan`');
    expect(planTier3Row(importTable)).toContain('`oat-project-import-plan`');
    expect(planTier3Row(liteTable)).toContain('`oat-project-lite`');
    expect(readDeclaredVersion(next)).toBe('1.1.11');
  });

  it('reports both lifecycle gate records in next and progress without routing on them', async () => {
    const quickStart = await readRepoFile(
      '.agents/skills/oat-project-quick-start/SKILL.md',
    );
    const next = await readRepoFile('.agents/skills/oat-project-next/SKILL.md');
    const progress = await readRepoFile(
      '.agents/skills/oat-project-progress/SKILL.md',
    );
    const normalize = (value: string) => value.replace(/\s+/g, ' ');
    const recordDoc = 'references/docs/gate-approval-record.md';

    // The readers document a record only quick-start writes; removing the
    // writer leaves them describing a record nothing produces.
    expect(
      normalize(
        quickStart.slice(
          quickStart.indexOf('### Gate Execution'),
          quickStart.indexOf('### Step 3.7:'),
        ),
      ),
    ).toMatch(/write `oat_quick_start_gate` to `\$PROJECT_PATH\/state\.md`/);

    const nextState = next.slice(
      next.indexOf('### Step 1: Read Project State'),
      next.indexOf('### Step 2:'),
    );
    expect(nextState).toMatch(/\| `oat_quick_start_gate`\s+\| Reported only/);
    const nextAnnounce = normalize(
      next.slice(
        next.indexOf('### Step 6: Announce and Invoke'),
        next.indexOf('## Success Criteria'),
      ),
    );
    expect(nextAnnounce).toContain(recordDoc);
    expect(nextAnnounce).toContain(
      'Quick-start gate: {status}/{disposition}, decided {decided_at}, fingerprint {config_fingerprint} (as recorded)',
    );
    expect(nextAnnounce).not.toMatch(/superseded|no gate configured/);
    expect(nextAnnounce).toContain('(no record written)');
    expect(nextAnnounce).toMatch(/adds no route and no warning/);
    expect(nextAnnounce).toMatch(/quick plan readiness/i);
    const nextExitGate = normalize(
      next.slice(
        next.indexOf('**5.0: Unresolved implementation exit gate**'),
        next.indexOf('**5.1'),
      ),
    );
    expect(nextExitGate).toContain(recordDoc);

    const progressStatus = normalize(
      progress.slice(
        progress.indexOf('### Step 4: For Each Project, Show Status'),
        progress.indexOf('### Step 5: Determine Next Skill'),
      ),
    );
    expect(progressStatus).toContain('`oat_implement_exit_gate`');
    expect(progressStatus).toContain('`oat_quick_start_gate`');
    expect(progressStatus).toContain('`oat_brief_gate`');
    expect(progressStatus).toContain(
      'Brief Gate: {status}/{disposition}, decided {decided_at}, fingerprint {config_fingerprint} (as recorded), or "None" (brief mode only)',
    );
    expect(progressStatus).toContain(recordDoc);
    expect(progressStatus).toContain(
      'Quick-Start Gate: {status}/{disposition}, decided {decided_at}, fingerprint {config_fingerprint} (as recorded), or "None"',
    );
    expect(progressStatus).not.toMatch(/superseded|currently resolved/);
    expect(progressStatus).toContain(
      'Exit Gate: {status}/{disposition} as recorded, or "None"',
    );
    expect(progressStatus).toMatch(/adds no route and no warning/);
  });

  it('supports project completion before or after PR merge in every mode', async () => {
    const progress = await readRepoFile(
      '.agents/skills/oat-project-progress/SKILL.md',
    );
    expect(readDeclaredVersion(progress)).toBe('1.4.11');

    const modeSections = [
      [
        'spec-driven',
        progress.slice(
          progress.indexOf('**Spec-Driven mode'),
          progress.indexOf('**Quick mode'),
        ),
      ],
      [
        'quick',
        progress.slice(
          progress.indexOf('**Quick mode'),
          progress.indexOf('**Import mode'),
        ),
      ],
      [
        'import',
        progress.slice(
          progress.indexOf('**Import mode'),
          progress.indexOf('**Lite mode'),
        ),
      ],
      ['lite', progress.slice(progress.indexOf('**Lite mode'))],
    ] as const;

    for (const [mode, section] of modeSections) {
      expect(section, `${mode} pr_open route`).toMatch(
        /\|\s*implement\s*\|\s*pr_open\s*\|\s*`oat-project-complete`/i,
      );
    }

    for (const skillName of ['oat-project-pr-final', 'oat-project-complete']) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(content, `${skillName} completion-before-merge`).toMatch(
        /complete before merge/i,
      );
      expect(content, `${skillName} merge-before-completion`).toMatch(
        /merge before complet/i,
      );
      expect(content, `${skillName} open PR permissive`).toMatch(
        /open PR is not a blocker/i,
      );
      expect(content, `${skillName} no ordering config`).not.toContain(
        'completeBeforeMerge',
      );
    }

    const complete = await readRepoFile(
      '.agents/skills/oat-project-complete/SKILL.md',
    );
    expect(complete).toMatch(/sync[\s\S]{0,120}open PR body/i);
  });

  it('documents phase-review setup across project workflow references', async () => {
    const artifacts = await readRepoFile(
      'apps/oat-docs/docs/reference/project-artifacts.md',
    );
    const reviews = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/reviews/index.md',
    );
    const lifecycle = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/lifecycle.md',
    );

    for (const [name, content] of [
      ['artifacts', artifacts],
      ['reviews', reviews],
      ['lifecycle', lifecycle],
    ] as const) {
      expect(content, `${name} setup timing`).toMatch(
        /stable\s+phase\s+IDs[\s\S]{0,300}before[\s\S]{0,180}plan\s+artifact\s+review/i,
      );
      expect(content, `${name} target eligibility`).toMatch(
        /explicitly\s+configured[\s\S]{0,160}enabled[\s\S]{0,160}available/i,
      );
      expect(content, `${name} choices`).toMatch(
        /all\s+phases[\s\S]{0,200}selected\s+phases[\s\S]{0,200}disabled/i,
      );
      expect(content, `${name} preservation`).toMatch(
        /explicit[\s\S]{0,120}`oat_phase_review_gate`[\s\S]{0,240}(?:preserv|unchanged)[\s\S]{0,180}(?:without|no)[\s\S]{0,100}(?:prompt|re-prompt)/i,
      );
    }

    expect(lifecycle).toMatch(/provider native plan mode[\s\S]*import/i);
  });

  it('aligns dispatch readiness, cursor enforcement, and codex output ownership', async () => {
    const lifecycle = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/lifecycle.md',
    );
    const dispatchPolicy = await readRepoFile(
      'apps/oat-docs/docs/workflows/advanced/dispatch-ceiling.md',
    );
    const execution = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/execution/implementation-execution.md',
    );
    const scope = await readRepoFile(
      'apps/oat-docs/docs/provider-sync/scope-and-surface.md',
    );
    const providers = await readRepoFile(
      'apps/oat-docs/docs/provider-sync/providers.md',
    );
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );

    expect(lifecycle).toMatch(
      /non-interactive planning[\s\S]{0,220}not implementation-ready[\s\S]{0,220}(?:block|resolver succeeds)/i,
    );
    expect(lifecycle).not.toMatch(
      /non-interactive planning leaves it unresolved[\s\S]{0,160}implementation preflight/i,
    );
    expect(dispatchPolicy).toMatch(
      /Codex[\s\S]{0,240}Luna[\s\S]{0,120}`low`[\s\S]{0,120}`max`[\s\S]{0,240}Sol[\s\S]{0,140}`max`/i,
    );

    expect(
      implement,
      'canonical implement skill cursor native variant',
    ).toMatch(
      /Cursor[\s\S]{0,360}dispatchArgs\.variant[\s\S]{0,260}(?:native|agent type)/i,
    );
    expect(
      execution,
      'implementation execution docs use Cursor native variants',
    ).toMatch(
      /Cursor[\s\S]{0,360}dispatchArgs\.variant[\s\S]{0,260}(?:native|agent type)/i,
    );

    for (const [name, content] of [
      ['canonical implement skill', implement],
      ['implementation execution docs', execution],
    ] as const) {
      expect(
        content,
        `${name} no stale cursor unsupported example`,
      ).not.toMatch(/cursor, unsupported — no adapter; informational/i);
    }

    expect(scope).toMatch(
      /\.codex\/config\.toml[\s\S]{0,320}(?:every|all) generated project[\s\S]{0,240}(?:repository-owned|version-controlled)[\s\S]{0,240}no automatic ignore/i,
    );
    expect(scope).toMatch(/user[\s\S]{0,180}~\/\.codex/i);
    expect(scope).not.toMatch(/user-scope role generation remains.*deferred/i);

    expect(providers).toMatch(
      /Project sync (?:writes|maintains)[\s\S]{0,120}version-controlled[\s\S]{0,180}94 pinned variants[\s\S]{0,180}GPT-6\.1 Terra/i,
    );
    expect(providers).toMatch(
      /Codex `max`[\s\S]{0,120}GPT-6\.2 Sol and Astra, GPT-6\.1 Sol, GPT-6 Luna, Sol, and Astra[\s\S]{0,100}GPT-5\.6 Sol/i,
    );
    expect(providers).not.toMatch(
      /26 pinned variants|max.*only for the Sol family/i,
    );
    expect(providers).not.toMatch(
      /Project sync commits the supported catalogue/i,
    );
    expect(providers).toMatch(
      /project-generated[\s\S]{0,180}(?:repository-owned|version-controlled)[\s\S]{0,200}(?:never|no)[\s\S]{0,80}(?:auto-ignore|automatic ignore)/i,
    );
  });

  it('documents shipped user Codex materialization ownership in the review guide', async () => {
    const reviews = await readRepoFile(
      'apps/oat-docs/docs/workflows/projects/reviews/index.md',
    );

    expect(reviews).toMatch(
      /user-config[^\n]{0,100}(?:roles? )?materialize[^\n]{0,100}`~\/\.codex`/i,
    );
    expect(reviews).toMatch(
      /project-config[^\n]{0,100}supported-catalogue[^\n]{0,180}project-scoped[^\n]{0,100}version-controlled/i,
    );
    expect(reviews).not.toMatch(
      /user-scope Codex role generation[^\n]{0,120}(?:deferred|not (?:implemented|available))/i,
    );
  });

  it('pins the gate-aware skill set against live oat_gateable declarations', async () => {
    // The override parser rejects keys outside GATE_AWARE_SKILLS. If a skill
    // gains or loses `oat_gateable: true` without updating that constant, a
    // legitimate override would be rejected or an inert one accepted.
    const repoRoot = join(process.cwd(), '..', '..');
    const skillsRoot = join(repoRoot, '.agents', 'skills');
    const entries = await readdir(skillsRoot, { withFileTypes: true });
    const declared: string[] = [];

    for (const entry of entries.filter((candidate) =>
      candidate.isDirectory(),
    )) {
      let content: string;
      try {
        content = await readRawRepoFile(
          `.agents/skills/${entry.name}/SKILL.md`,
        );
      } catch {
        continue;
      }
      if (/^oat_gateable:\s*true\s*$/m.test(content)) {
        declared.push(entry.name);
      }
    }

    expect(declared.sort()).toEqual([...GATE_AWARE_SKILLS].sort());
  });

  it('tracks the p04 planning skill contract versions', async () => {
    const expectedVersions = [
      ['oat-project-plan-writing', '1.2.46'],
      ['oat-project-plan', '1.4.25'],
      ['oat-project-quick-start', '2.3.31'],
      ['oat-project-import-plan', '1.4.27'],
      ['oat-project-lite', '1.1.19'],
      ['oat-project-review-provide', '1.5.23'],
    ] as const;

    for (const [skillName, expectedVersion] of expectedVersions) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(readDeclaredVersion(content), skillName).toBe(expectedVersion);
    }
  });

  it('scopes lifecycle gate posture to the active planning workflow and implementation', async () => {
    const shared = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const preserveIndex = shared.indexOf(
      '### 1. Preserve an explicit existing map',
    );
    const probeIndex = shared.indexOf(
      '### 2. Probe only the caller-supplied relevant set',
    );
    expect(preserveIndex).toBeGreaterThanOrEqual(0);
    expect(probeIndex).toBeGreaterThan(preserveIndex);
    expect(shared).toMatch(
      /caller MUST supply[\s\S]{0,180}own planning entry-point skill plus[\s\S]{0,80}`oat-project-implement`/i,
    );
    expect(shared).toMatch(
      /probes and offers choices only for that[\s\S]{0,80}caller-supplied set/i,
    );
    expect(shared).toMatch(/Do not\s+probe any other gate-aware skill/i);
    expect(shared).not.toMatch(/probe each gate-aware skill read-only/i);

    const callers = [
      ['oat-project-plan', 'oat-project-plan'],
      ['oat-project-quick-start', 'oat-project-quick-start'],
      ['oat-project-lite', 'oat-project-lite'],
      ['oat-project-import-plan', 'oat-project-import-plan'],
    ] as const;
    for (const [skill, ownGate] of callers) {
      const content = await readRepoFile(`.agents/skills/${skill}/SKILL.md`);
      const start = content.indexOf('Configure Lifecycle Gate Posture');
      expect(start, `${skill} posture section`).toBeGreaterThanOrEqual(0);
      const next = content.indexOf('\n### ', start + 1);
      const section = content.slice(start, next < 0 ? undefined : next);
      expect(section, `${skill} exact relevant set`).toMatch(
        new RegExp(
          `Supply exactly this relevant set:[\\s\\S]{0,100}\`${ownGate}\`[\\s\\S]{0,80}\`oat-project-implement\``,
        ),
      );
    }

    const allConfigured = [
      'oat-project-quick-start',
      'oat-project-lite',
      'oat-project-import-plan',
      'oat-project-plan',
      'oat-project-implement',
    ];
    const quickRelevant = allConfigured.filter((skill) =>
      ['oat-project-quick-start', 'oat-project-implement'].includes(skill),
    );
    expect(quickRelevant).toEqual([
      'oat-project-quick-start',
      'oat-project-implement',
    ]);
  });

  it('tracks Dispatch Report V1 workflow contract versions and provenance boundaries', async () => {
    const expectedVersions = [
      ['oat-project-implement', '2.3.34'],
      ['oat-project-review-provide', '1.5.23'],
      ['oat-project-review-provide-remote', '1.1.12'],
    ] as const;

    for (const [skillName, expectedVersion] of expectedVersions) {
      const content = await readRepoFile(
        `.agents/skills/${skillName}/SKILL.md`,
      );
      expect(readDeclaredVersion(content), skillName).toBe(expectedVersion);
      const invocations = [
        ...content
          .replace(/\\\r?\n\s*/g, ' ')
          .matchAll(
            /(?:pnpm run cli -- project|oat project) dispatch-ceiling resolve[^`\n]*/g,
          ),
      ]
        .map(([command]) => command.trim())
        .filter((command) => command.includes('--provider'));
      expect(
        invocations.length,
        `${skillName} actionable resolver invocations`,
      ).toBeGreaterThan(0);
      for (const invocation of invocations) {
        expect(invocation, `${skillName} report scope`).toMatch(
          /--report-scope\s+\S+/,
        );
        expect(invocation, `${skillName} literal report action`).toMatch(
          /--report-action\s+(implementation|fix|review)(?:\s|$)/,
        );
      }
      expect(content, `${skillName} versioned report`).toContain(
        'dispatchReport.schemaVersion: 1',
      );
      expect(content, `${skillName} report renderer`).toContain(
        'formatDispatchReport(dispatchReport)',
      );
      expect(content, `${skillName} report-derived stamp`).toContain(
        'formatDispatchStamp(dispatchReport)',
      );
      expectDispatchStampFieldContract(content, skillName);
      expect(content, `${skillName} target retention`).toMatch(
        /providers\.<provider>\.dispatchArgs[\s\S]{0,220}providers\.<provider>\.selection\.target/,
      );
      expect(content, `${skillName} configured provenance`).toMatch(
        /configured/i,
      );
      expect(content, `${skillName} producer provenance`).toMatch(
        /(?:diversity|producer)/i,
      );
      expect(content, `${skillName} runtime provenance`).toMatch(
        /runtime(?:Identity|\s+identity)/i,
      );
    }
  });

  it('loads project dispatch through the provider-neutral engine', async () => {
    const adapterPath =
      '.agents/skills/oat-project-dispatch-subagents/SKILL.md';
    const enginePath = '.agents/skills/oat-dispatch-subagents/SKILL.md';
    const portableAdapterPath =
      '`${SKILLS_ROOT}/oat-project-dispatch-subagents/SKILL.md`';
    const portableEnginePath =
      '`${SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md`';
    const independentAdapterPath =
      '`${PROJECT_DISPATCH_SKILLS_ROOT}/oat-project-dispatch-subagents/SKILL.md`';
    const independentEnginePath =
      '`${DISPATCH_SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md`';
    const adapter = await readRepoFile(adapterPath);
    const engine = await readRepoFile(enginePath);
    const consumers = [
      '.agents/skills/oat-project-implement/SKILL.md',
      '.agents/skills/oat-project-plan-writing/SKILL.md',
      '.agents/agents/oat-phase-implementer.md',
    ];

    expect(engine).toMatch(/^name:\s*oat-dispatch-subagents$/m);
    expect(readDeclaredVersion(engine)).toBe('1.2.14');
    expect(engine).toMatch(/^user-invocable:\s*false$/m);
    expect(adapter).toMatch(/^name:\s*oat-project-dispatch-subagents$/m);
    expect(readDeclaredVersion(adapter)).toBe('1.1.9');
    expect(adapter).toContain('oat-dispatch-subagents');
    expect(engine).toMatch(/resolved dispatch policy or named ceiling/i);
    expect(engine).toMatch(
      /intersect configured candidates[\s\S]{0,120}(?:catalog|selectors)/i,
    );
    expect(engine).toMatch(/catalog snapshot[\s\S]{0,160}dispatch context/i);
    expect(adapter).toMatch(
      /Phase implementer[\s\S]{0,240}complete phase[\s\S]{0,180}per-task commits/i,
    );
    expect(engine).toMatch(
      /select one[\s\S]{0,180}provider-CLI[\s\S]{0,180}before launch/i,
    );
    expect(engine).toMatch(
      /record route, selection source, selection reason, candidates/i,
    );
    expect(engine).toMatch(
      /accepted launch[\s\S]{0,180}(?:terminal|no replacement)/i,
    );
    expect(engine).toMatch(
      /choose foreground or background deliberately[\s\S]{0,240}expected duration/i,
    );
    expect(engine).toMatch(
      /transcript filesystem metadata[\s\S]{0,240}never authorizes replacement/i,
    );
    expect(adapter).toMatch(
      /planning (?:self-)?review[\s\S]{0,180}inherit[\s\S]{0,280}implementation phase review[\s\S]{0,240}(?:named )?ceiling/i,
    );
    expect(adapter).toMatch(
      /root owns implementation phase-review selection[\s\S]{0,320}pre-start CLI reviewer route/i,
    );
    expect(adapter).toMatch(/Gate independence is project policy/i);
    expect(adapter).toMatch(/configured cross-family gates/i);
    expect(engine).toMatch(/invalid-run-abort[\s\S]{0,220}never authorizes/i);
    expect(adapter).toMatch(
      /tracked smoke marker[\s\S]{0,320}invalid-run-abort/i,
    );

    for (const path of consumers) {
      const content = await readRepoFile(path);
      if (path === '.agents/agents/oat-phase-implementer.md') {
        // The materialized agent binds installed roots like every other
        // consumer; there is no bare-path exemption to inherit.
        expect(content, path).toContain(independentAdapterPath);
        expect(content, path).toContain(independentEnginePath);
        expect(content, path).not.toContain(portableAdapterPath);
        expect(content, path).not.toContain(portableEnginePath);
        expect(content, path).not.toContain(adapterPath);
        expect(content, path).not.toContain(enginePath);
      } else if (path === '.agents/skills/oat-project-implement/SKILL.md') {
        expect(content, path).toContain(independentAdapterPath);
        expect(content, path).toContain(independentEnginePath);
        expect(content, path).not.toContain(portableAdapterPath);
        expect(content, path).not.toContain(portableEnginePath);
        expect(content, path).not.toContain(adapterPath);
        expect(content, path).not.toContain(enginePath);
      } else {
        expect(content, path).toContain(portableAdapterPath);
        expect(content, path).toContain(portableEnginePath);
        expect(content, path).not.toContain(adapterPath);
        expect(content, path).not.toContain(enginePath);
      }
    }
  });

  it('pins portable user-default agents to installed-root sibling reads', async () => {
    const agents = [
      ['.agents/agents/oat-phase-implementer.md', '1.1.12'],
      ['.agents/agents/oat-reviewer.md', '1.2.17'],
      ['.agents/agents/oat-codebase-mapper.md', '1.0.2'],
    ] as const;

    for (const [path, expectedVersion] of agents) {
      const content = await readRepoFile(path);

      expect(readDeclaredVersion(content), path).toBe(expectedVersion);
      // Materialized agents have no portable loaded-agent root, so the order is
      // user scope then project scope with no invented loaded candidate.
      expect(content, `${path} candidate order`).toMatch(
        /\$\{HOME\}\/\.agents\/skills`[\s\S]{0,160}<repo-root>\/\.agents\/skills`/,
      );
      expect(content, `${path} invents no loaded-agent root`).not.toMatch(
        /\$\{(?:SKILL_DIR|AGENT_DIR)\}/,
      );
      expect(content, `${path} forbids ambient discovery`).toContain(
        'never ambient discovery',
      );
      expect(content, `${path} has no bare cross-skill read`).not.toMatch(
        /(?:\.\.?\/)?\.agents\/skills\/[a-zA-Z0-9_-]+\/(?:SKILL\.md|references)/,
      );
      expect(content, `${path} has no parent-relative sibling hop`).not.toMatch(
        /(?<![/a-zA-Z0-9_.-])\.\.\/[a-zA-Z0-9_-]+\/(?:SKILL\.md|references)/,
      );
    }

    const reviewer = await readRepoFile('.agents/agents/oat-reviewer.md');
    expect(reviewer).toContain(
      '${DISPATCH_SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md',
    );
    expect(reviewer).toContain(
      '${ORCHESTRATION_SKILLS_ROOT}/subagent-orchestration/references/model-selection-principles.md',
    );
    // The reviewer stays out of the project lifecycle adapter.
    expect(reviewer).not.toContain(
      '${PROJECT_DISPATCH_SKILLS_ROOT}/oat-project-dispatch-subagents/SKILL.md',
    );

    const mapper = await readRepoFile('.agents/agents/oat-codebase-mapper.md');
    expect(mapper).toContain(
      '${KNOWLEDGE_INDEX_SKILLS_ROOT}/oat-repo-knowledge-index/references/templates/',
    );
    expect(mapper).toContain(
      'oat tools install workflows --scope <user|project>',
    );
  });

  it('pins portable research-pack callers to installed-root schema reads', async () => {
    const callers = [
      ['.agents/skills/analyze/SKILL.md', '0.2.1'],
      ['.agents/skills/compare/SKILL.md', '0.1.2'],
    ] as const;

    for (const [path, expectedVersion] of callers) {
      const content = await readRepoFile(path);

      expect(readDeclaredVersion(content), path).toBe(expectedVersion);
      // Loaded-skill candidate order: loaded scope, then user, then project.
      expect(content, `${path} candidate order`).toMatch(
        /\$\{SKILL_DIR\}\/\.\.`[\s\S]{0,160}\$\{HOME\}\/\.agents\/skills`[\s\S]{0,160}<repo-root>\/\.agents\/skills`/,
      );
      expect(content, `${path} forbids ambient discovery`).toContain(
        'never ambient discovery',
      );
      expect(content, `${path} names owning-pack recovery`).toContain(
        'oat tools install research --scope <user|project>',
      );
      expect(content, `${path} names owning-pack update recovery`).toContain(
        'oat tools update --pack research --scope <user|project>',
      );
      expect(
        content,
        `${path} has no repo-relative cross-skill read`,
      ).not.toMatch(
        /(?:\.\.?\/)?\.agents\/skills\/[a-zA-Z0-9_-]+\/(?:SKILL\.md|references)/,
      );
      expect(content, `${path} has no parent-relative sibling hop`).not.toMatch(
        /(?<![/a-zA-Z0-9_.-])\.\.\/[a-zA-Z0-9_-]+\/(?:SKILL\.md|references)/,
      );
      expect(content, `${path} binds the research root`).toContain(
        '${RESEARCH_SKILLS_ROOT}/deep-research/references/',
      );
    }
  });

  it('pins portable utility-pack callers to installed-root sibling reads', async () => {
    const callers = [
      ['.agents/skills/oat-dispatch-subagents/SKILL.md', '1.2.14'],
      ['.agents/skills/oat-repo-improve/SKILL.md', '2.1.7'],
      ['.agents/skills/oat-review-provide-remote/SKILL.md', '1.1.4'],
    ] as const;

    for (const [path, expectedVersion] of callers) {
      const content = await readRepoFile(path);

      expect(readDeclaredVersion(content), path).toBe(expectedVersion);
      // Loaded-skill candidate order: loaded scope, then user, then project.
      expect(content, `${path} candidate order`).toMatch(
        /\$\{SKILL_DIR\}\/\.\.`[\s\S]{0,160}\$\{HOME\}\/\.agents\/skills`[\s\S]{0,160}<repo-root>\/\.agents\/skills`/,
      );
      expect(content, `${path} forbids ambient discovery`).toContain(
        'never ambient discovery',
      );
      expect(content, `${path} names owning-pack recovery`).toContain(
        'oat tools install utility --scope <user|project>',
      );
      expect(content, `${path} names owning-pack update recovery`).toContain(
        'oat tools update --pack utility --scope <user|project>',
      );
      expect(
        content,
        `${path} has no repo-relative cross-skill read`,
      ).not.toMatch(
        /(?:\.\.?\/)?\.agents\/skills\/[a-zA-Z0-9_-]+\/(?:SKILL\.md|references)/,
      );
      expect(content, `${path} has no parent-relative sibling hop`).not.toMatch(
        /(?<![/a-zA-Z0-9_.-])\.\.\/[a-zA-Z0-9_-]+\/(?:SKILL\.md|references)/,
      );
    }

    const remote = await readRepoFile(
      '.agents/skills/oat-review-provide-remote/SKILL.md',
    );
    expect(remote).toContain(
      '${REVIEW_PROVIDE_SKILLS_ROOT}/oat-review-provide/references/review-artifact-template.md',
    );

    const repoImprove = await readRepoFile(
      '.agents/skills/oat-repo-improve/SKILL.md',
    );
    // Independent roots keep mixed-scope installs resolvable.
    expect(repoImprove).toContain(
      '${DISPATCH_SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md',
    );
    expect(repoImprove).toContain(
      '${ORCHESTRATION_SKILLS_ROOT}/subagent-orchestration/references/model-selection-principles.md',
    );
  });

  it('separates accepted-launch fallback from caller-authorized recovery', async () => {
    const engine = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/SKILL.md',
    );
    const recovery = engine.slice(engine.indexOf('## Acceptance and Recovery'));

    expect(recovery).toMatch(
      /accepted launch[\s\S]{0,180}terminal for automatic replacement eligibility/i,
    );
    expect(recovery).toMatch(
      /route[\s\S]{0,80}model[\s\S]{0,80}provider[\s\S]{0,160}replacement[\s\S]{0,160}forbidden fallback/i,
    );
    expect(recovery).toMatch(
      /same-target[\s\S]{0,180}bounded recovery[\s\S]{0,220}continuation/i,
    );
    expect(recovery).toMatch(
      /caller-specific lifecycle contract[\s\S]{0,280}scope[\s\S]{0,120}exact target[\s\S]{0,120}numeric budget[\s\S]{0,120}(?:canonical )?record[\s\S]{0,120}stop conditions/i,
    );
    expect(recovery).toMatch(
      /scope-expanding[\s\S]{0,160}consequential[\s\S]{0,200}(?:operator|user) direction/i,
    );
    expect(recovery).toMatch(
      /default-deny[\s\S]{0,220}oat-project-implement[\s\S]{0,400}wave[\s\S]{0,80}execution[\s\S]{0,160}autonomous projects[\s\S]{0,160}cloud-project[\s\S]{0,80}orchestration[\s\S]{0,160}reviewers/i,
    );
    expect(recovery).toMatch(
      /no post-acceptance outcome[\s\S]{0,180}(?:another|replacement) route eligible/i,
    );
  });

  it('loads generic guidance and exactly one active-provider mechanics reference', async () => {
    const selectionRoot = '.agents/skills/subagent-orchestration';
    const mechanicsRoot = '.agents/skills/oat-dispatch-subagents';
    const contract = await readRepoFile(`${mechanicsRoot}/SKILL.md`);
    const principles = await readRepoFile(
      `${selectionRoot}/references/model-selection-principles.md`,
    );
    const cursor = await readRepoFile(
      `${mechanicsRoot}/references/provider-cursor.md`,
    );
    const codex = await readRepoFile(
      `${mechanicsRoot}/references/provider-codex.md`,
    );
    const claude = await readRepoFile(
      `${mechanicsRoot}/references/provider-claude.md`,
    );
    const consumerSpecs = [
      {
        path: '.agents/skills/oat-project-implement/SKILL.md',
        heading: '## Shared Subagent Dispatch Contract',
      },
      {
        path: '.agents/skills/oat-project-plan-writing/SKILL.md',
        heading: '## Shared Subagent Dispatch Contract',
      },
      {
        path: '.agents/skills/oat-project-dispatch-subagents/SKILL.md',
        heading: '## Required Loading',
      },
      {
        path: '.agents/skills/oat-cursor-cloud-projects/SKILL.md',
        heading: '### Step 4: Load Cursor Dispatch Context When Needed',
        provider: 'cursor',
      },
      {
        path: '.agents/skills/oat-repo-improve/SKILL.md',
        heading: '### Step 2: Select Orchestration Tier',
      },
      {
        path: '.agents/agents/oat-reviewer.md',
        heading: '## Bounded Reviewer Reconnaissance',
      },
      {
        path: '.agents/agents/oat-phase-implementer.md',
        heading: '## Shared Dispatch Contract',
      },
    ] as const;

    expect(principles).toMatch(/Five Task Classes/);
    for (const provider of ['cursor', 'codex', 'claude']) {
      await expect(
        readRepoFile(`${selectionRoot}/references/provider-${provider}.md`),
      ).resolves.toMatch(/Model Selection/);
      expect(contract).toContain(
        `subagent-orchestration/references/provider-${provider}.md`,
      );
      expect(contract).toContain(`references/provider-${provider}.md`);
    }
    for (const spec of consumerSpecs) {
      const content = await readRepoFile(spec.path);
      const start = content.indexOf(spec.heading);
      const headingPrefix = spec.heading.startsWith('### ')
        ? '\n### '
        : '\n## ';
      const end = content.indexOf(headingPrefix, start + spec.heading.length);
      const loadingBlock = content.slice(start, end === -1 ? undefined : end);
      const engineIndex = loadingBlock.indexOf('oat-dispatch-subagents');
      const principlesIndex = loadingBlock.indexOf(
        'subagent-orchestration/references/model-selection-principles.md',
      );
      const selectionInstruction = spec.provider
        ? loadingBlock.match(
            new RegExp(
              `subagent-orchestration/references/provider-${spec.provider}\\.md`,
              'i',
            ),
          )
        : loadingBlock.match(
            /read\s+exactly\s+one\s+(?:active-provider\s+|matching\s+)?selection\s+reference/i,
          );
      const mechanicsInstruction = spec.provider
        ? loadingBlock.match(
            new RegExp(
              `oat-dispatch-subagents/references/provider-${spec.provider}\\.md`,
              'i',
            ),
          )
        : loadingBlock.match(/matching\s+mechanics\s+reference/i);
      const selectionProviders = [
        ...loadingBlock.matchAll(
          /subagent-orchestration\/references\/provider-(claude|codex|cursor)\.md/gi,
        ),
      ].map((match) => match[1]?.toLowerCase());
      const mechanicsProviders = [
        ...loadingBlock.matchAll(
          /oat-dispatch-subagents\/references\/provider-(claude|codex|cursor)\.md/gi,
        ),
      ].map((match) => match[1]?.toLowerCase());

      expect(start, `${spec.path} loading block`).toBeGreaterThanOrEqual(0);
      expect(
        engineIndex,
        `${spec.path} dispatch engine`,
      ).toBeGreaterThanOrEqual(0);
      expect(principlesIndex, `${spec.path} principles`).toBeGreaterThan(
        engineIndex,
      );
      expect(
        selectionInstruction?.index,
        `${spec.path} one provider selection`,
      ).toBeGreaterThan(principlesIndex);
      expect(
        mechanicsInstruction?.index,
        `${spec.path} matching provider mechanics`,
      ).toBeGreaterThan(selectionInstruction?.index ?? Number.MAX_SAFE_INTEGER);
      expect(
        loadingBlock.match(
          /read\s+exactly\s+one\s+(?:active-provider\s+|matching\s+)?selection\s+reference/gi,
        )?.length ?? 0,
        `${spec.path} selection cardinality`,
      ).toBe(spec.provider ? 0 : 1);
      expect(
        selectionProviders.length,
        `${spec.path} concrete selection references`,
      ).toBeLessThanOrEqual(1);
      expect(
        mechanicsProviders.length,
        `${spec.path} concrete mechanics references`,
      ).toBeLessThanOrEqual(1);
      if (selectionProviders.length > 0 || mechanicsProviders.length > 0) {
        expect(selectionProviders, `${spec.path} provider pairing`).toEqual(
          mechanicsProviders,
        );
      }
    }

    expect(cursor).toMatch(
      /dispatchArgs\.variant[\s\S]{0,700}(?:native agent type|native role)/i,
    );
    expect(cursor).toMatch(/omit(?:ted)? variant[\s\S]{0,120}inherit/i);
    expect(cursor).toMatch(
      /root and nested catalogs[\s\S]{0,180}(?:volatile|independent|snapshot)/i,
    );
    expect(cursor).toMatch(
      /pre-start CLI or SDK routes[\s\S]{0,360}native mismatch[\s\S]{0,260}recorded before launch/i,
    );
    expect(cursor).toMatch(
      /catalog-mismatch advisory[\s\S]{0,320}nearby native\s+candidates[\s\S]{0,240}do not\s+remove/i,
    );
    expect(codex).toMatch(/materialized role/i);
    expect(codex).toMatch(/maximum nesting depth/i);
    expect(codex).toMatch(/scoped writable roots/i);
    expect(codex).toMatch(/configured-invocation evidence/i);
    expect(claude).toMatch(/native agent tool/i);
    expect(claude).toContain('`claude -p`');
  });

  it('pins all task classes and ordered guidance freshness metadata', async () => {
    const selectionRoot = '.agents/skills/subagent-orchestration/references';
    const taskClasses = [
      'mechanical-recon',
      'intelligent-recon',
      'default-implementation',
      'hard-reasoning',
      'consequential',
    ] as const;
    const principles = await readRepoFile(
      `${selectionRoot}/model-selection-principles.md`,
    );
    const providers = await Promise.all(
      ['claude', 'codex', 'cursor'].map(async (provider) => [
        provider,
        await readRepoFile(`${selectionRoot}/provider-${provider}.md`),
      ]),
    );
    const taskClassSection = principles.slice(
      principles.indexOf('## Five Task Classes'),
      principles.indexOf('## Default, Economy, and Escalation'),
    );
    const taskClassRows = [
      ...taskClassSection.matchAll(/^\|\s*`([^`]+)`\s*\|\s*(.*?)\s*\|$/gm),
    ].map((match) => ({
      taskClass: match[1] ?? '',
      qualification: match[2] ?? '',
    }));
    const qualificationMarkers = {
      'mechanical-recon':
        /deterministic[\s\S]*(?:misses are visible|cheaply verified)/i,
      'intelligent-recon':
        /interpretation[\s\S]*(?:plausible miss|survive mechanical validation)/i,
      'default-implementation':
        /bounded[\s\S]*retain[\s\S]*reconcile dispersed context/i,
      'hard-reasoning':
        /ambiguity[\s\S]*(?:novelty|architecture|diagnosis|competing interpretations)/i,
      consequential:
        /security[\s\S]*(?:release safety|irreversible)[\s\S]*(?:adversarial|foundational|expensive failure)/i,
    } as const;

    expect(taskClassRows.map(({ taskClass }) => taskClass)).toEqual(
      taskClasses,
    );
    for (const { taskClass, qualification } of taskClassRows) {
      expect(qualification, `${taskClass} qualification`).toMatch(
        qualificationMarkers[taskClass as keyof typeof qualificationMarkers],
      );
    }
    expect(taskClassSection).toMatch(
      /Classify in this order:\s*deterministic verifiability,\s*silent-miss risk,\s*dispersed-context reconciliation,\s*ambiguity or novelty,\s*then consequence/i,
    );
    expect(taskClassSection).toMatch(/When uncertain, use the stronger class/i);

    const escalationSection = principles.slice(
      principles.indexOf('## Escalation Boundaries'),
      principles.indexOf('## Long Context'),
    );
    for (const [boundary, marker] of [
      [
        'mechanical to intelligent recon',
        /Mechanical to intelligent recon[\s\S]{0,160}(?:judgment|required to identify|miss would be silent)/i,
      ],
      [
        'recon to default implementation',
        /Recon to default implementation[\s\S]{0,180}retain[\s\S]{0,100}reconcil(?:e|ing) dispersed context/i,
      ],
      [
        'default implementation to hard reasoning',
        /Default implementation to hard reasoning[\s\S]{0,160}(?:ambiguity|novelty|reasoning difficulty)/i,
      ],
      [
        'any class to consequential',
        /Any class to consequential[\s\S]{0,180}(?:security|production impact|irreversibility)[\s\S]{0,120}(?:adversarial|expensive failure)/i,
      ],
    ] as const) {
      expect(escalationSection, boundary).toMatch(marker);
    }

    for (const [provider, content] of providers) {
      const frontmatter = getFrontmatterForTest(content);
      const metadata = Object.fromEntries(
        ['guidance_version', 'last_verified', 'review_after'].map((field) => [
          field,
          frontmatter.match(
            new RegExp(`^${field}:\\s*(\\d{4}-\\d{2}-\\d{2})$`, 'm'),
          )?.[1] ?? '',
        ]),
      );
      const timestamps = Object.values(metadata).map((value) =>
        Date.parse(`${value}T00:00:00Z`),
      );
      const matrixClasses = [
        ...content.matchAll(
          /^\|\s*`(mechanical-recon|intelligent-recon|default-implementation|hard-reasoning|consequential)`\s*\|/gm,
        ),
      ].map((match) => match[1]);

      expect(metadata, `${provider} freshness metadata`).toEqual({
        guidance_version: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        last_verified: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        review_after: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
      expect(
        timestamps.every(Number.isFinite),
        `${provider} parseable freshness dates`,
      ).toBe(true);
      expect(
        timestamps[0],
        `${provider} guidance version is not newer than verification`,
      ).toBeLessThanOrEqual(timestamps[1]!);
      expect(
        timestamps[1],
        `${provider} verification precedes review`,
      ).toBeLessThan(timestamps[2]!);
      expect(matrixClasses, `${provider} task-class matrix`).toEqual(
        taskClasses,
      );
    }

    const refresh = await readRepoFile(
      `${selectionRoot}/evidence-and-refresh.md`,
    );
    const refreshDates = [
      'guidance_version',
      'last_verified',
      'review_after',
      'stale_after',
    ].map((field) =>
      Date.parse(
        `${refresh.match(new RegExp(`^${field}:\\s*(\\d{4}-\\d{2}-\\d{2})$`, 'm'))?.[1] ?? ''}T00:00:00Z`,
      ),
    );
    expect(refreshDates.every(Number.isFinite)).toBe(true);
    expect(refreshDates[0]).toBeLessThanOrEqual(refreshDates[1]!);
    expect(refreshDates[1]).toBeLessThan(refreshDates[2]!);
    expect(refreshDates[2]).toBeLessThan(refreshDates[3]!);
  });

  it('keeps Claude hard and consequential routing Opus-first', async () => {
    const claude = await readRepoFile(
      '.agents/skills/subagent-orchestration/references/provider-claude.md',
    );
    const hardReasoningRow =
      claude.match(/^\|\s*`hard-reasoning`\s*\|(.+)$/m)?.[1] ?? '';
    const consequentialRow =
      claude.match(/^\|\s*`consequential`\s*\|(.+)$/m)?.[1] ?? '';

    expect(hardReasoningRow).toMatch(/^\s*Opus\b/i);
    expect(consequentialRow).toMatch(/^\s*Opus\b/i);
    expect(claude).toMatch(
      /Opus remains the hard-reasoning and consequential root default/i,
    );
    expect(claude).toMatch(
      /Escalate the\s+root from Opus to Fable only when unresolved ambiguity, exceptional novelty or\s+consequence, or a directly relevant Fable strength/i,
    );
    expect(claude).toMatch(
      /A consequential classification by itself is insufficient/i,
    );
    expect(claude).toMatch(
      /stronger safety classifier[\s\S]{0,180}not an\s+exception that inverts the general Opus-first policy/i,
    );
    const costPosture = claude.slice(
      claude.indexOf('## Root and Subagent Cost Posture'),
      claude.indexOf('## Cyber-Sensitive Evidence'),
    );
    expect(costPosture).toMatch(
      /strong, low-volume root orchestration[\s\S]{0,160}coherence-critical[\s\S]{0,180}bounded subagents carry\s+most execution volume/i,
    );
    expect(costPosture).toMatch(
      /Capture routine savings in higher-volume subagents[\s\S]{0,180}instead\s+of weakening the root orchestrator/i,
    );
  });

  it('keeps provider mechanics generic while retaining selectors and floors', async () => {
    const mechanicsRoot = '.agents/skills/oat-dispatch-subagents/references';
    const versionedModelMarkers = {
      claude: /\b(?:Haiku|Sonnet|Opus|Fable|Mythos)\s+\d/i,
      codex: /\bGPT-\d/i,
      cursor: /\b(?:composer|gpt|claude|grok|gemini|kimi|glm)[- ]\d/i,
    } as const;
    const providerFamilyMarkers = {
      claude: /\b(?:Haiku|Sonnet|Opus|Fable|Mythos)\b/i,
      codex: /\b(?:GPT|o[134])(?:[-\s]|\b)/i,
      cursor:
        /\b(?:Composer|Grok|Gemini|Kimi|GLM|GPT|Haiku|Sonnet|Opus|Fable|Mythos)\b/i,
    } as const;

    for (const provider of ['claude', 'codex', 'cursor'] as const) {
      const mechanics = await readRepoFile(
        `${mechanicsRoot}/provider-${provider}.md`,
      );
      const taskClassStart = mechanics.indexOf('## Task-Class Resolution');
      const taskClassEnd = mechanics.indexOf(
        '\n## ',
        taskClassStart + '## Task-Class Resolution'.length,
      );
      const taskClassResolution = mechanics.slice(
        taskClassStart,
        taskClassEnd === -1 ? undefined : taskClassEnd,
      );
      const recommendationParagraphs = mechanics
        .split(/\n\n+/)
        .filter(
          (paragraph) =>
            /(?:mechanical-recon|intelligent-recon|default-implementation|hard-reasoning|consequential|default|economy|escalat|recommend|prefer|choose|select|best|route)/i.test(
              paragraph,
            ) ||
            (/^(?:[-*]|\d+\.)\s/m.test(paragraph) &&
              providerFamilyMarkers[provider].test(paragraph)),
        );
      const recommendationTables = (
        mechanics.match(/(?:^\|.*\|\n?){2,}/gm) ?? []
      ).filter((table) =>
        /(?:task class|class|model|family|default|economy|escalation|recommend|preferred|route)/i.test(
          table.split('\n')[0] ?? '',
        ),
      );

      expect(mechanics, `${provider} generic model selector`).toMatch(
        /model (?:enum|choices|selector|resolution)|model\/effort selectors/i,
      );
      expect(mechanics, `${provider} generic class floor`).toMatch(
        /class floor|requested floor/i,
      );
      expect(mechanics, `${provider} task-class resolution`).toMatch(
        /^## Task-Class Resolution$/m,
      );
      expect(mechanics, `${provider} no versioned named models`).not.toMatch(
        versionedModelMarkers[provider],
      );
      expect(
        taskClassResolution,
        `${provider} no task-class family recommendations`,
      ).not.toMatch(providerFamilyMarkers[provider]);
      for (const paragraph of recommendationParagraphs) {
        expect(
          paragraph,
          `${provider} no named recommendation paragraph`,
        ).not.toMatch(providerFamilyMarkers[provider]);
      }
      for (const table of recommendationTables) {
        expect(table, `${provider} no named recommendation table`).not.toMatch(
          providerFamilyMarkers[provider],
        );
      }
      expect(mechanics, `${provider} no dated selection heading`).not.toMatch(
        /^## (?:Current Families|Dated Task-Class Matrix|Model Recommendations|Recommendation Matrix)$/m,
      );
    }
  });

  it('keeps dispatch guidance evidence additive and floor-neutral', async () => {
    const schema = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/references/record-schema.md',
    );
    const engine = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/SKILL.md',
    );
    const request =
      schema.match(/^## Request[\s\S]*?```yaml\n([\s\S]*?)\n```/m)?.[1] ?? '';
    const legacyRecord =
      schema.match(/^## Legacy Record[\s\S]*?```yaml\n([\s\S]*?)\n```/m)?.[1] ??
      '';
    const enrichedRecord =
      schema.match(/^## Record[\s\S]*?```yaml\n([\s\S]*?)\n```/m)?.[1] ?? '';
    const optionalEvidence =
      schema.match(
        /^## Optional Model-Guidance Evidence[\s\S]*?```yaml\n([\s\S]*?)\n```/m,
      )?.[1] ?? '';
    const guidanceFields = [
      'reasoning_mode_selector',
      'service_tier_selector',
      'guidance_reference',
      'guidance_version',
      'guidance_verified_at',
      'guidance_status',
    ] as const;
    const requestSelectorMapping =
      schema.match(
        /`reasoning_mode` and `service_tier` are normalized[\s\S]*?(?=\n\n`dispatch_policy`)/i,
      )?.[0] ?? '';
    const recordBaselineFields = [
      'request_id',
      'caller',
      'scope',
      'objective',
      'action',
      'role_name',
      'role_class',
      'provider',
      'dispatch_context',
      'authority',
      'role_selector',
      'model_selector',
      'effort_selector',
      'selection_source',
      'selection_reason',
      'selected_route',
      'launch_status',
      'child_outcome',
    ] as const;

    expect(schema).toMatch(
      /following fields are optional for legacy callers[\s\S]{0,180}dated provider\s+mapping influenced selection/i,
    );
    expect(schema).toMatch(
      /legacy\s+`explicit-downgrade` example above is valid only for an unconstrained request/i,
    );
    for (const [requestField, recordField] of [
      ['reasoning_mode', 'reasoning_mode_selector'],
      ['service_tier', 'service_tier_selector'],
    ] as const) {
      expect(request, `request intent ${requestField}`).toMatch(
        new RegExp(`^${requestField}:`, 'm'),
      );
      expect(enrichedRecord, `resolved record evidence ${recordField}`).toMatch(
        new RegExp(`^${recordField}:`, 'm'),
      );
      expect(
        requestSelectorMapping,
        `${requestField} to ${recordField} mapping`,
      ).toContain(`\`${requestField}\``);
      expect(
        requestSelectorMapping,
        `${requestField} to ${recordField} mapping`,
      ).toContain(`\`${recordField}\``);
    }
    expect(requestSelectorMapping).toMatch(
      /launch evidence[\s\S]{0,180}not blind copies[\s\S]{0,180}provider-native controls/i,
    );
    for (const field of recordBaselineFields) {
      expect(legacyRecord, `legacy record baseline ${field}`).toMatch(
        new RegExp(`^${field}:`, 'm'),
      );
      expect(enrichedRecord, `enriched record baseline ${field}`).toMatch(
        new RegExp(`^${field}:`, 'm'),
      );
    }
    for (const field of guidanceFields) {
      expect(enrichedRecord, `enriched record ${field}`).toMatch(
        new RegExp(`^${field}:`, 'm'),
      );
      expect(optionalEvidence, `optional evidence ${field}`).toMatch(
        new RegExp(`^${field}:`, 'm'),
      );
      expect(legacyRecord, `legacy record omits ${field}`).not.toMatch(
        new RegExp(`^${field}:`, 'm'),
      );
    }
    expect(schema).toMatch(
      /service tier never changes `model_class_floor` or `floor_satisfaction`/i,
    );
    expect(schema).toMatch(
      /Unknown tier semantics must be recorded as a diagnostic and may block a\s+consequential route/i,
    );
    expect(engine).toMatch(
      /fast or priority tier[\s\S]{0,180}never satisfies a higher task-class floor/i,
    );
  });

  it('aligns human selection fields with smoke evidence wire paths', async () => {
    const engine = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/SKILL.md',
    );
    const schema = await readRepoFile(
      '.agents/skills/oat-dispatch-subagents/references/record-schema.md',
    );
    const contract = `${engine}\n${schema}`;
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const smoke = await readRepoFile('tools/smoke/CONTRACT.md');

    for (const [name, content] of [
      ['shared dispatch contract', contract],
      ['implementation dispatch notes', implement],
      ['smoke evidence contract', smoke],
    ] as const) {
      expect(content, `${name} selection reason`).toContain('selection_reason');
      expect(content, `${name} candidates`).toContain('candidates_considered');
    }
    for (const reason of [
      'native-catalog',
      'native-catalog-unsatisfying',
      'pre-start-rejection',
      'inherit',
    ]) {
      expect(contract).toContain(reason);
      expect(implement).toContain(reason);
      expect(smoke).toContain(reason);
    }
    expect(smoke).toMatch(
      /selection_reason[\s\S]{0,160}selection\.reason[\s\S]{0,240}candidates_considered[\s\S]{0,160}selection\.candidatesConsidered/,
    );
    expect(smoke).toMatch(
      /candidates_considered[\s\S]{0,120}ordered decision evidence[\s\S]{0,120}never be sorted/i,
    );
    expect(smoke).toContain('`gate-target` is intentionally outside this');
    expect(smoke).toMatch(/separate canonical[\s\S]{0,40}gate JSON/i);
  });

  it('makes planning inheritance and root-owned phase review executable', async () => {
    const planning = await readRepoFile(
      '.agents/skills/oat-project-plan-writing/SKILL.md',
    );
    const phaseAgent = await readRepoFile(
      '.agents/agents/oat-phase-implementer.md',
    );
    const implement = await readRepoFile(
      '.agents/skills/oat-project-implement/SKILL.md',
    );
    const autoLoop = planning.slice(
      planning.indexOf('## Auto Artifact-Review Loop'),
      planning.indexOf('## Canonical Plan Format'),
    );
    const reviewRoute = implement.slice(
      implement.indexOf('### Per-Phase Review'),
      implement.indexOf('### Optional External Phase Review Gate'),
    );
    const resumeRoute = implement.slice(
      implement.indexOf('### Step 1.5: Resumption Detection'),
      implement.indexOf('### Step 2: Read Plan Document'),
    );

    expect(autoLoop).toMatch(
      /Default:[\s\S]{0,220}parent-at-or-above-ceiling[\s\S]{0,180}omit the child model[\s\S]{0,120}selection_reason: inherit/i,
    );
    expect(autoLoop).toMatch(
      /Exception:[\s\S]{0,180}planning parent is unknown or below the ceiling[\s\S]{0,180}concrete ceiling target/i,
    );
    expect(autoLoop).toMatch(
      /terminal timeout[\s\S]{0,120}(?:blocks|escalates)[\s\S]{0,160}cannot launch a replacement/i,
    );

    expect(reviewRoute).toContain('--role reviewer');
    expect(reviewRoute).toMatch(/Do not pass[\s\S]{0,80}`--ceiling-tier`/i);
    expect(reviewRoute).toMatch(/root workflow owns implementation review/i);
    expect(reviewRoute).toMatch(/exact\s+review payload before launch/i);
    expect(reviewRoute).toContain('selection reason');
    expect(reviewRoute).toContain('candidates');
    expect(reviewRoute).toMatch(
      /After acceptance[\s\S]{0,220}only through the accepted reviewer\s+handle/i,
    );
    expect(reviewRoute).toMatch(
      /Critical\/High findings[\s\S]{0,260}Resume the original phase implementer handle/i,
    );
    expect(reviewRoute).toMatch(
      /fresh phase implementer[\s\S]{0,160}same exact target[\s\S]{0,240}original `request_id`[\s\S]{0,120}`continuation_events`/i,
    );
    expect(reviewRoute).toMatch(
      /do not support resuming a completed child handle[\s\S]{0,120}expected rather than an anomalous recovery/i,
    );
    expect(phaseAgent).toMatch(/do not own[\s\S]{0,120}phase review dispatch/i);
    expect(phaseAgent).toMatch(/Never dispatch implementation\s+self-review/i);
    expect(phaseAgent).toMatch(
      /Concurrent child writers[\s\S]{0,180}(?:disjoint|separate worktree)/i,
    );
    expect(resumeRoute).toContain('root-owned');
    expect(resumeRoute).toMatch(
      /root reviewer launch was accepted[\s\S]{0,180}existing reviewer handle[\s\S]{0,180}never replace/i,
    );
    expect(resumeRoute).toContain('explicitly');
    expect(resumeRoute).toMatch(/rejected before\s+child start/i);
    expect(resumeRoute).toContain('resume the original phase implementer');
    expect(resumeRoute).toMatch(
      /fresh same-target[\s\S]{0,160}original[\s\S]{0,80}`request_id`[\s\S]{0,80}`continuation_events`/i,
    );
    expect(resumeRoute).not.toMatch(/re-dispatch the reviewer/i);
  });

  it('requires quick-start to describe session-context synthesis and discovery backfill', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillPath = join(
      repoRoot,
      '.agents',
      'skills',
      'oat-project-quick-start',
      'SKILL.md',
    );
    const content = await readFile(skillPath, 'utf8');

    expect(content).toMatch(
      /synthesi(?:ze|s)\s+`?discovery\.md`?\s+from .*session context/i,
    );
    expect(content).toMatch(
      /backfill(?:s|ing)? .*discovery.*(discussion|q&a|decisions)/i,
    );
    expect(content).toMatch(
      /ask only (?:the )?minimum additional questions needed to remove blockers/i,
    );
  });

  it('tracks the quick-start skill contract version explicitly', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillPath = join(
      repoRoot,
      '.agents',
      'skills',
      'oat-project-quick-start',
      'SKILL.md',
    );
    const content = await readFile(skillPath, 'utf8');

    expect(readDeclaredVersion(content)).toBe('2.3.31');
  });

  it('documents quick-start selective config fallback to collaborative', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillPath = join(
      repoRoot,
      '.agents',
      'skills',
      'oat-project-quick-start',
      'SKILL.md',
    );
    const content = await readFile(skillPath, 'utf8');

    expect(
      content,
      'quick-start must accept workflow.designMode=selective from config',
    ).toMatch(/\$CONFIG_MODE" = "selective"/);
    expect(
      content,
      'quick-start must treat selective as collaborative for lightweight design',
    ).toMatch(/treating as collaborative for lightweight design/i);
    expect(
      content,
      'quick-start must point users to full oat-project-design for Selective Collaborative',
    ).toMatch(
      /Selective Collaborative is only available in full oat-project-design/,
    );
  });

  it('preserves the selective collaborative review-pass contract', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillPath = join(
      repoRoot,
      '.agents',
      'skills',
      'oat-project-design',
      'SKILL.md',
    );
    const referencePath = join(
      repoRoot,
      '.agents',
      'skills',
      'oat-project-design',
      'references',
      'selective-review-pass.md',
    );
    const skillContent = await readFile(skillPath, 'utf8');
    const referenceContent = await readFile(referencePath, 'utf8');

    expect(
      readDeclaredVersion(skillContent),
      'oat-project-design selective-mode contract version must stay explicit',
    ).toBe('2.3.14');
    expect(
      skillContent,
      'Step 4a heading must remain present for selective review-pass flow',
    ).toMatch(/### Step 4a: Selective Review Pass/);
    expect(skillContent, 'Step 4a must name routine classifications').toMatch(
      /`routine`/,
    );
    expect(
      skillContent,
      'Step 4a must name needs-eyes classifications',
    ).toMatch(/`needs-eyes`/);
    expect(
      skillContent,
      'Step 4a must preserve the conservative-bias rule',
    ).toMatch(/any one needs-eyes signal marks the section `needs-eyes`/i);
    expect(
      skillContent,
      'Step 4a must force at least one live review section',
    ).toMatch(/force `Overview \+ Architecture` to `needs-eyes`/i);
    expect(
      skillContent,
      'Step 4a must reveal the Section Review Plan before drafting',
    ).toMatch(/Section Review Plan|Section review plan/);
    expect(
      skillContent,
      'Step 4a must point maintainers to the selective review-pass reference',
    ).toMatch(/references\/selective-review-pass\.md/);
    expect(
      skillContent,
      'Step 1.5 picker copy must use canonical selective wording',
    ).toMatch(/high-risk sections live/);
    expect(
      skillContent,
      'Step 1.5 picker copy must use canonical draft review wording',
    ).toMatch(/you review the committed file/);
    expect(referenceContent).toMatch(/^## Signal Set$/m);
    expect(referenceContent).toMatch(/^## Adequate Grounding$/m);
    expect(referenceContent).toMatch(/^## Recommendation Rules$/m);
    expect(referenceContent).toMatch(/^## Edge Cases$/m);
    expect(referenceContent).toMatch(/^## Dogfood Notes$/m);
  });

  it('reports missing quick-start-specific discovery guidance', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      'oat-project-quick-start',
      [
        '---',
        'name: oat-project-quick-start',
        'description: Use when validating quick-start specific guardrails.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        'metadata:',
        '  version: 1.0.0',
        '---',
        '',
        '# Quick Start',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ QUICK START',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '',
        'Minimal body without the required quick-start discovery semantics.',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    expect(result.findings).toEqual([
      expect.objectContaining({
        file: skillPath,
        message:
          'Quick-start must describe synthesizing discovery.md from session context when enough detail is already available',
      }),
      expect.objectContaining({
        file: skillPath,
        message:
          'Quick-start must describe backfilling discovery.md after startup Q&A before planning',
      }),
      expect.objectContaining({
        file: skillPath,
        message:
          'Quick-start must limit follow-up questions to the minimum needed to remove blockers',
      }),
      expect.objectContaining({
        file: skillPath,
        message:
          'Quick-start must treat a bare project name as insufficient input, ask for a project description, and avoid inferring scope from the repo',
      }),
    ]);
  });

  it('accepts equivalent quick-start wording for discovery synthesis guidance', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);
    await createSkillFile(
      root,
      'oat-project-quick-start',
      [
        '---',
        'name: oat-project-quick-start',
        'version: 1.0.0',
        'description: Use when validating quick-start specific guardrails.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        '---',
        '',
        '# Quick Start',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ QUICK START',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '',
        'Populate `discovery.md` from the current session context when enough detail already exists.',
        'Only ask the minimum follow-up questions required to unblock planning.',
        'If startup Q&A is needed, record that discussion and the resulting decisions back into discovery.md before finalizing plan.md.',
        'A bare project name alone is not enough context to start discovery.',
        'Ask the user for a short project description when only the project name was provided.',
        'Do not infer requirements from the repo before that description is available.',
      ].join('\n'),
    );

    const result = await validateOatSkills(root);
    // The fixture keeps the deprecated top-level version alias, so that
    // blocking alias error is the only finding expected.
    expect(result.findings).toEqual([
      aliasFinding(
        join(root, '.agents', 'skills', 'oat-project-quick-start', 'SKILL.md'),
        '1.0.0',
      ),
    ]);
  });

  it('requires changed canonical skills to bump version relative to base ref', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);

    const skillPath = await createSkillFile(
      root,
      'oat-version-check',
      currentSkillContent(
        'oat-version-check',
        '1.2.3',
        'Updated skill instructions without a version bump.',
      ),
    );

    const result = await validateOatSkills(
      root,
      { baseRef: 'origin/main' },
      {
        gitExecFile: async (_file, args) => {
          if (args[0] === 'diff') {
            return {
              stdout: '.agents/skills/oat-version-check/SKILL.md\0',
              stderr: '',
            };
          }

          if (
            args[0] === 'show' &&
            args[1] === 'origin/main:.agents/skills/oat-version-check/SKILL.md'
          ) {
            return {
              stdout: currentSkillContent(
                'oat-version-check',
                '1.2.3',
                'Previous skill instructions.',
              ),
              stderr: '',
            };
          }

          throw new Error(`Unexpected command: git ${args.join(' ')}`);
        },
      },
    );

    expect(result.findings).toContainEqual({
      file: skillPath,
      message:
        'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3); ' +
        'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
    });
  });

  it('requires changed canonical skills to increase version relative to base ref', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);

    const skillPath = await createSkillFile(
      root,
      'oat-version-regression',
      currentSkillContent(
        'oat-version-regression',
        '1.2.2',
        'Updated skill instructions with a regressed version.',
      ),
    );

    const result = await validateOatSkills(
      root,
      { baseRef: 'origin/main' },
      {
        gitExecFile: async (_file, args) => {
          if (args[0] === 'diff') {
            return {
              stdout: '.agents/skills/oat-version-regression/SKILL.md\0',
              stderr: '',
            };
          }

          if (
            args[0] === 'show' &&
            args[1] ===
              'origin/main:.agents/skills/oat-version-regression/SKILL.md'
          ) {
            return {
              stdout: currentSkillContent(
                'oat-version-regression',
                '1.2.3',
                'Previous skill instructions.',
              ),
              stderr: '',
            };
          }

          throw new Error(`Unexpected command: git ${args.join(' ')}`);
        },
      },
    );

    expect(result.findings).toContainEqual({
      file: skillPath,
      message:
        'Changed canonical skill or agent role version must increase relative to origin/main (base 1.2.3, current 1.2.2); ' +
        'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
    });
  });

  it('allows changed canonical skills when the version increases', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);

    await createSkillFile(
      root,
      'oat-version-bumped',
      currentSkillContent(
        'oat-version-bumped',
        '1.2.4',
        'Updated skill instructions with a version bump.',
      ),
    );

    const result = await validateOatSkills(
      root,
      { baseRef: 'origin/main' },
      {
        gitExecFile: async (_file, args) => {
          if (args[0] === 'diff') {
            return {
              stdout: '.agents/skills/oat-version-bumped/SKILL.md\0',
              stderr: '',
            };
          }

          if (
            args[0] === 'show' &&
            args[1] === 'origin/main:.agents/skills/oat-version-bumped/SKILL.md'
          ) {
            return {
              stdout: currentSkillContent(
                'oat-version-bumped',
                '1.2.3',
                'Previous skill instructions.',
              ),
              stderr: '',
            };
          }

          throw new Error(`Unexpected command: git ${args.join(' ')}`);
        },
      },
    );

    // The bumped fixture still uses the deprecated top-level alias, so that
    // alias error is the only finding expected.
    expect(result.findings).toEqual([
      aliasFinding(
        join(root, '.agents', 'skills', 'oat-version-bumped', 'SKILL.md'),
        '1.2.4',
      ),
    ]);
  });

  it('allows brand-new canonical skills that do not exist at the base ref', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);

    await createSkillFile(
      root,
      'oat-brand-new-skill',
      currentSkillContent(
        'oat-brand-new-skill',
        '1.0.0',
        'Brand-new skill content.',
      ),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      {
        gitExecFile: async (_file, args) => {
          if (args[0] === 'diff') {
            return {
              stdout: '.agents/skills/oat-brand-new-skill/SKILL.md\0',
              stderr: '',
            };
          }

          if (
            args[0] === 'show' &&
            args[1] ===
              'origin/main:.agents/skills/oat-brand-new-skill/SKILL.md'
          ) {
            throw new Error('not found');
          }

          throw new Error(`Unexpected command: git ${args.join(' ')}`);
        },
      },
    );

    expect(result).toEqual({
      validatedSkillCount: 1,
      findings: [],
    });
  });

  it('reports a changed skill that declares no version key at all', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-validate-'));
    tempDirs.push(root);

    // This used to be the "skips version-bump enforcement" case: a changed
    // skill with no version key fell through a silent `continue`, so dropping
    // the version was the one edit that could defeat the bump gate outright.
    const skillPath = await createSkillFile(
      root,
      'oat-no-version-enforcement',
      [
        '---',
        'name: oat-no-version-enforcement',
        'description: Use when validating oat skill structure. Provides a valid fixture for validator tests.',
        'disable-model-invocation: true',
        'user-invocable: true',
        'allowed-tools: Read, Write',
        '---',
        '',
        '# Demo',
        '',
        '## Progress Indicators (User-Facing)',
        '',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        ' OAT ▸ DEMO',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '',
        'Current content without any version key.',
      ].join('\n'),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      {
        gitExecFile: async (_file, args) => {
          if (args[0] === 'diff') {
            return {
              stdout: '.agents/skills/oat-no-version-enforcement/SKILL.md\0',
              stderr: '',
            };
          }

          if (
            args[0] === 'show' &&
            args[1] ===
              'origin/main:.agents/skills/oat-no-version-enforcement/SKILL.md'
          ) {
            return {
              stdout: currentSkillContent(
                'oat-no-version-enforcement',
                '1.2.3',
                'Previous versioned content.',
              ),
              stderr: '',
            };
          }

          throw new Error(`Unexpected command: git ${args.join(' ')}`);
        },
      },
    );

    expect(result).toEqual({
      validatedSkillCount: 1,
      findings: [
        {
          file: skillPath,
          code: 'skill-version-missing',
          severity: 'error',
          message:
            'Frontmatter declares no resolvable version; declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
        },
      ],
    });
  });

  it('requires pack-gated workflows to query effective tool availability', async () => {
    const brainstorm = await readRepoFile(
      '.agents/skills/oat-brainstorm/SKILL.md',
    );
    const destinations = await readRepoFile(
      '.agents/skills/oat-brainstorm/references/destinations.md',
    );
    const projectDocument = await readRepoFile(
      '.agents/skills/oat-project-document/SKILL.md',
    );
    const projectSummary = await readRepoFile(
      '.agents/skills/oat-project-summary/SKILL.md',
    );

    for (const content of [
      brainstorm,
      destinations,
      projectDocument,
      projectSummary,
    ]) {
      expect(content).not.toMatch(/oat config get tools\./);
    }
    for (const pack of ['ideas', 'project-management', 'workflows']) {
      expect(brainstorm).toContain(`oat tools has ${pack}`);
      expect(destinations).toContain(`oat tools has ${pack}`);
    }
    expect(projectDocument).toContain('oat tools has project-management');
    expect(projectSummary).toContain('oat tools has project-management');

    for (const content of [projectDocument, projectSummary]) {
      expect(getFrontmatterForTest(content)).toContain('Bash(oat tools:*)');
    }
  });

  it('grants oat template to curated-allowlist skills that copy templates', async () => {
    const projectRetro = await readRepoFile(
      '.agents/skills/oat-project-retro/SKILL.md',
    );
    const projectSummary = await readRepoFile(
      '.agents/skills/oat-project-summary/SKILL.md',
    );

    const curatedCallers = await Promise.all(
      ['design', 'spec', 'plan'].map((name) =>
        readRepoFile(`.agents/skills/oat-project-${name}/SKILL.md`),
      ),
    );

    for (const content of [projectRetro, projectSummary, ...curatedCallers]) {
      expect(content).toContain('oat template resolve');
      expect(getFrontmatterForTest(content)).toContain('Bash(oat template:*)');
    }
    // Retro creates `references/` before the copy; `--output` creates no
    // directories.
    expect(getFrontmatterForTest(projectRetro)).toContain('Bash(mkdir:*)');
  });

  it("resolves oat-wrap-up's summary template through the CLI", async () => {
    const [wrapUp, reportTemplate] = await Promise.all([
      readRepoFile('.agents/skills/oat-wrap-up/SKILL.md'),
      readRepoFile('.agents/skills/oat-wrap-up/references/report-template.md'),
    ]);

    // A user-scope-only install has no repository `.oat/templates/`, so the
    // skill reads the template through the repository, user, bundle order.
    expect(wrapUp).toContain('oat template resolve summary --json');
    // The bundle tier reports `path: null`; `--output` copies its content.
    expect(wrapUp).toMatch(/oat template resolve summary --output /);
    expect(readDeclaredVersion(wrapUp)).toBe('1.0.5');
    for (const content of [wrapUp, reportTemplate]) {
      expect(content).not.toContain('.oat/templates/summary.md');
    }
  });

  it('grants oat-docs-analyze the read-only nav sync and manifest checks', async () => {
    const docsAnalyze = await readRepoFile(
      '.agents/skills/oat-docs-analyze/SKILL.md',
    );
    const frontmatter = getFrontmatterForTest(docsAnalyze);

    // The grants are prefix matches, so `--check` comes first and the writing
    // forms stay ungranted.
    expect(docsAnalyze).toContain(
      'oat docs nav sync --check --target-dir <docs-app-dir>',
    );
    expect(frontmatter).toContain('Bash(oat docs nav sync --check:*)');
    expect(docsAnalyze).toContain(
      'oat docs generate-index --check --docs-dir <docs-source-dir> --output <manifest-path> --json',
    );
    expect(frontmatter).toContain('Bash(oat docs generate-index --check:*)');
    expect(frontmatter).not.toMatch(
      /Bash\(oat(?: docs(?: nav(?: sync)?| generate-index)?)?:\*\)|Bash\(\*\)|Bash,|Bash$/m,
    );
  });

  it('restricts the docs ownership recommendation to strict evidence for an undeclared configured app', async () => {
    const docsAnalyze = await readRepoFile(
      '.agents/skills/oat-docs-analyze/SKILL.md',
    );

    expect(docsAnalyze).toContain(
      'only when the analyzed Fumadocs app resolves to the configured\n`documentation.root` and `documentation.navOwner` is unset.',
    );
    expect(docsAnalyze).toContain(
      'Require exit 0 and output confirming strict nav sync comparison for the\nundeclared app.',
    );
    expect(docsAnalyze).toContain(
      'If `documentation.root`\nis unset or points to another app, keep `ask_user` for the analyzed app.',
    );
    expect(docsAnalyze).toContain(
      'Honor an existing owner for the configured app.',
    );
  });

  it('pins the brainstorm persistence invariant by project scope', async () => {
    const brainstorm = await readRepoFile(
      '.agents/skills/oat-brainstorm/SKILL.md',
    );
    const destinations = await readRepoFile(
      '.agents/skills/oat-brainstorm/references/destinations.md',
    );

    expect(brainstorm).toMatch(
      /Persistence invariant:[\s\S]*?shared and local project artifacts[\s\S]*?exact-path branch commits/,
    );
    expect(brainstorm).toMatch(
      /Synced project[\s\S]*?validated `oat project push --json` receipt[\s\S]*?never stage a synced artifact on the parent branch/,
    );
    expect(brainstorm).toContain(
      'clean fold-back, both dirty fold-back choices,\nand the brainstorming reference-file route',
    );
    expect(brainstorm).toContain(
      'exact-path branch commit for shared/local, validated project-ref push for synced',
    );
    expect(brainstorm).not.toContain(
      'No fold-back commit on a dirty working tree',
    );
    expect(destinations).toMatch(
      /If clean:[\s\S]*?validated `oat project push --json` receipt for synced[\s\S]*?exact-path branch commit for shared\/local/,
    );
    expect(destinations).toMatch(
      /\(a\)[\s\S]*?validated `oat project push --json` receipt for synced[\s\S]*?exact-path branch commit for shared\/local/,
    );
    expect(destinations).toMatch(
      /\(b\)[\s\S]*?validated project-ref push for synced[\s\S]*?exact-path branch commit for shared\/local/,
    );
    expect(destinations).toMatch(
      /\(c\)[\s\S]*?independently resolves scope[\s\S]*?synced-push versus shared\/local-commit split/,
    );
  });

  it('keeps arrival scope failures non-blocking in progress and next routing', async () => {
    for (const skillPath of [
      '.agents/skills/oat-project-progress/SKILL.md',
      '.agents/skills/oat-project-next/SKILL.md',
    ]) {
      const content = await readRepoFile(skillPath);
      expect(content).toContain('if ! PROJECT_SCOPE=$(oat project scope');
      expect(content).toContain(
        'skipping arrival pull and continuing with available local state',
      );
      expect(content).not.toMatch(
        /PROJECT_SCOPE=\$\(oat project scope[^\n]+\) \|\| exit 1/,
      );
    }
  });

  it('keeps shared and local arrival successful in bootstrap workflows', async () => {
    for (const skillPath of [
      '.agents/skills/oat-worktree-bootstrap/SKILL.md',
      '.agents/skills/oat-worktree-bootstrap-auto/SKILL.md',
      '.agents/skills/oat-cursor-cloud-projects/SKILL.md',
      '.agents/skills/oat-project-autonomous/SKILL.md',
    ]) {
      const content = await readRepoFile(skillPath);
      expect(content).toMatch(
        /if \[ "\$PROJECT_SCOPE" = "synced" \]; then\n\s+oat project pull/,
      );
      expect(content).not.toMatch(
        /\[ "\$PROJECT_SCOPE" = "synced" \] && oat project pull/,
      );
    }
  });

  it('requires project-summary decision promotion to pass every record section', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-summary/SKILL.md',
    );
    const stepSeven = content.match(
      /### Step 7: Promote Key Decisions[\s\S]*?(?=### Step 8:)/,
    )?.[0];

    expect(stepSeven).toBeDefined();
    expect(stepSeven).toMatch(
      /oat decision new "<title>"[\s\S]*--context "<context>"[\s\S]*--decision "<decision>"[\s\S]*--consequences "<consequences>"/,
    );
    expect(stepSeven).not.toMatch(/oat decision new[\s\S]{0,300}\bTODO\b/);
  });

  it('requires backlog capture to use atomic CLI creation with the confirmed estimate', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-pjm-add-backlog-item/SKILL.md',
    );

    expect(content).toMatch(
      /oat backlog new "\{title\}"[\s\S]*--scope-estimate "<confirmed-scope-estimate>"/,
    );
    expect(content).toMatch(
      /oat backlog new[\s\S]*Acceptance Criteria[\s\S]*Curated Overview/,
    );
    expect(content).not.toContain('oat backlog generate-id');
    expect(content).not.toContain('oat backlog regenerate-index');
    expect(content).not.toContain('ITEM_PATH=');
  });
});

describe('lite mode skill contracts', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  it('import-plan offers lite for single-phase plans and preserves import provenance', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-import-plan/SKILL.md',
    );
    const normalization = content.indexOf(
      '### Step 3: Normalize Into Canonical OAT plan.md',
    );
    const offer = content.indexOf('### Step 3.5: Lite Offer');
    const metadata = content.indexOf('### Step 4: Update Plan Metadata');
    const offerSection = content.slice(offer, metadata);
    const phaseGate = content.slice(
      content.indexOf('### Step 4.25: Configure Optional Phase Gate Review'),
      content.indexOf('### Step 4.5:'),
    );
    const stateWrite = content.slice(
      content.indexOf('### Step 5: Update Project State'),
      content.indexOf('### Step 5.5:'),
    );

    expect(normalization).toBeGreaterThanOrEqual(0);
    expect(offer).toBeGreaterThan(normalization);
    expect(metadata).toBeGreaterThan(offer);
    expect(offerSection).toMatch(/exactly one `## Phase` heading/i);
    expect(offerSection).toMatch(
      /`oat_plan_parallel_groups`[\s\S]{0,100}empty/i,
    );
    expect(offerSection).toMatch(
      /AskUserQuestion[\s\S]{0,180}lite[\s\S]{0,120}Recommended/i,
    );
    expect(offerSection).toMatch(
      /single-phase plans can still be multi-session\s+work/i,
    );
    expect(offerSection).toMatch(
      /Summary[\s\S]{0,220}Decisions[\s\S]{0,220}Assumptions[\s\S]{0,220}Out of Scope[\s\S]{0,220}Validation Criteria/i,
    );
    expect(phaseGate).toMatch(/lite offer was accepted[\s\S]{0,120}skip/i);
    expect(stateWrite).toContain('oat_workflow_mode: lite');
    expect(stateWrite).toContain('oat_workflow_origin: imported');
    expect(stateWrite).toMatch(/oat_import_reference|oat_import_\*/);
    expect(stateWrite).toContain('oat_plan_source: imported');
    expect(readDeclaredVersion(content)).toBe('1.4.27');
  });

  it('lite bypasses implementation checkpoints', async () => {
    const [planResume, closeout, phaseExecution] = await Promise.all([
      readRepoFile(
        '.agents/skills/oat-project-implement/references/plan-and-resume.md',
      ),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/completion-and-closeout.md',
      ),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/phase-execution.md',
      ),
    ]);
    const checkpointStep = planResume.slice(
      planResume.indexOf('### Step 2.5: Confirm Plan HiLL Checkpoints'),
      planResume.indexOf('### Step 2.6:'),
    );
    const finalHill = closeout.slice(
      closeout.indexOf('### Step 15: Final HiLL Closeout Sequence'),
      closeout.indexOf('### Step 16:'),
    );

    expect(checkpointStep).toMatch(
      /oat_workflow_mode[\s\S]{0,120}lite[\s\S]{0,220}checkpoint state[\s\S]{0,120}none/i,
    );
    expect(checkpointStep).toMatch(
      /without reading[\s\S]{0,120}oat_plan_hill_phases/i,
    );
    expect(checkpointStep).toMatch(
      /skip[\s\S]{0,160}workflow preference[\s\S]{0,160}standard checkpoint prompt[\s\S]{0,160}auto-review preference prompt/i,
    );
    expect(checkpointStep).toContain(
      'oat_auto_review_at_hill_checkpoints: false # lite: no checkpoints',
    );
    expect(finalHill).toMatch(/lite[\s\S]{0,100}no final HiLL approval step/i);
    expect(finalHill).toMatch(/passed\s+final review[\s\S]{0,180}closeout/i);
    const resolutionContract = finalHill.match(
      /# BEGIN LITE CLOSEOUT RESOLUTION CONTRACT\n([\s\S]*?)# END LITE CLOSEOUT RESOLUTION CONTRACT/,
    )?.[1];
    expect(resolutionContract).toBeDefined();

    const { stdout } = await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${resolutionContract}\nprintf 'checkpoint=%s\\napproval=%s\\nawaiting=%s\\nautonomous=%s\\n' "$FINAL_CHECKPOINT_EXISTS" "$APPROVAL" "$AWAITING_APPROVAL_REACHABLE" "$AUTONOMOUS_APPROVAL_REACHABLE"`,
      ],
      {
        env: {
          ...process.env,
          WORKFLOW_MODE: 'lite',
          OAT_PLAN_HILL_PHASES: '[]',
          OAT_AUTONOMOUS: '1',
          GENERIC_PRE_APPROVAL: 'summary document pr',
          PHASE_REVIEW_STATUS: 'passed',
          FINAL_REVIEW_STATUS: 'passed',
        },
      },
    );
    expect(stdout).toContain('checkpoint=false');
    expect(stdout).toContain('approval=not_required');
    expect(stdout).toContain('awaiting=false');
    expect(stdout).toContain('autonomous=false');
    expect(phaseExecution).toContain('lite is always a single phase');
  });

  it('lite collapses closeout', async () => {
    const [closeout, next, prFinal, summary, document] = await Promise.all([
      readRepoFile(
        '.agents/skills/oat-project-implement/references/completion-and-closeout.md',
      ),
      readRepoFile('.agents/skills/oat-project-next/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-pr-final/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-summary/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-document/SKILL.md'),
    ]);
    const closeoutStep = closeout.slice(
      closeout.indexOf('### Step 15: Final HiLL Closeout Sequence'),
      closeout.indexOf('### Step 16:'),
    );
    const nextFinalRoutes = next.slice(
      next.indexOf('**5.4: Final code review not passed**'),
      next.indexOf('### Step 6:'),
    );
    const prSummary = prFinal.slice(
      prFinal.indexOf('**Step 3.0: Check for summary.md**'),
      prFinal.indexOf('**Step 3.1:'),
    );
    const closeoutContract = closeoutStep.match(
      /# BEGIN LITE CLOSEOUT RESOLUTION CONTRACT\n([\s\S]*?)# END LITE CLOSEOUT RESOLUTION CONTRACT/,
    )?.[1];
    const prContract = prSummary.match(
      /# BEGIN LITE PR SUMMARY ROUTE CONTRACT\n([\s\S]*?)# END LITE PR SUMMARY ROUTE CONTRACT/,
    )?.[1];

    expect(closeoutStep).toMatch(
      /lite[\s\S]{0,500}workflow\.postImplementSequence\.lite\.preApproval/i,
    );
    expect(closeoutStep).toMatch(
      /generic[\s\S]{0,160}workflow\.postImplementSequence[\s\S]{0,220}not[\s\S]{0,120}opt-in/i,
    );
    expect(closeoutStep).toMatch(
      /default[\s\S]{0,120}`\[pr\]`[\s\S]{0,300}`\[summary, pr\]`[\s\S]{0,120}unchanged/i,
    );
    expect(closeoutStep).toMatch(/lite[\s\S]{0,500}never[\s\S]{0,80}`retro`/i);
    expect(nextFinalRoutes).toMatch(
      /oat_workflow_mode[\s\S]{0,120}lite[\s\S]{0,220}oat-project-pr-final/i,
    );
    expect(nextFinalRoutes.indexOf('oat_workflow_mode: lite')).toBeLessThan(
      nextFinalRoutes.indexOf('**5.5: Summary not done**'),
    );
    expect(prSummary).toMatch(
      /lite[\s\S]{0,120}do not[\s\S]{0,120}summary\.md/i,
    );
    expect(prSummary).toMatch(
      /plan\.md[\s\S]{0,240}Summary[\s\S]{0,160}Decisions[\s\S]{0,160}Validation Criteria/i,
    );
    expect(prSummary).toMatch(
      /implementation\.md[\s\S]{0,180}Final Summary[\s\S]{0,180}reduced assurance/i,
    );
    expect(closeoutContract).toBeDefined();
    expect(prContract).toBeDefined();

    const config = JSON.parse(await readRepoFile('.oat/config.json')) as {
      workflow: {
        postImplementSequence: {
          preApproval: string[];
          postApproval: string[];
        };
      };
    };
    expect(config.workflow.postImplementSequence.preApproval).toEqual([
      'summary',
      'document',
      'pr',
    ]);

    const runCloseout = async (litePreApproval = '') => {
      const { stdout } = await execFileAsync(
        '/bin/bash',
        [
          '-c',
          `${closeoutContract}\nprintf 'pre=%s\\npost=%s\\napproval=%s\\nrecap=%s\\norder=%s\\n' "${'${PRE_APPROVAL[*]}'}" "${'${POST_APPROVAL[*]}'}" "$APPROVAL" "$PROJECT_RECAP_REACHABLE" "${'${ORDERED_CLOSEOUT[*]}'}"`,
        ],
        {
          env: {
            ...process.env,
            WORKFLOW_MODE: 'lite',
            GENERIC_PRE_APPROVAL:
              config.workflow.postImplementSequence.preApproval.join(' '),
            GENERIC_POST_APPROVAL: 'retro',
            LITE_PRE_APPROVAL: litePreApproval,
            OAT_PLAN_HILL_PHASES: '[]',
            OAT_AUTONOMOUS: '1',
            PHASE_REVIEW_STATUS: 'passed',
            FINAL_REVIEW_STATUS: 'passed',
          },
        },
      );
      return stdout;
    };

    expect(await runCloseout()).toContain(
      'pre=pr\npost=\napproval=not_required',
    );
    expect(await runCloseout()).toContain(
      'recap=false\norder=phase-review final-review pr complete',
    );
    expect(await runCloseout('summary pr')).toContain(
      'pre=summary pr\npost=\napproval=not_required',
    );
    expect(await runCloseout('summary pr')).toContain(
      'recap=false\norder=phase-review final-review summary pr complete',
    );
    expect(await runCloseout('summary retro pr')).not.toContain('retro');
    await expect(
      execFileAsync('/bin/bash', ['-c', closeoutContract ?? 'exit 1'], {
        env: {
          ...process.env,
          WORKFLOW_MODE: 'lite',
          PHASE_REVIEW_STATUS: 'passed',
          FINAL_REVIEW_STATUS: 'pending',
        },
      }),
    ).rejects.toMatchObject({ code: 65 });

    const { stdout: prRoute } = await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${prContract}\nprintf 'strategy=%s\\ngeneric=%s\\n' "$PR_SUMMARY_STRATEGY" "$GENERIC_SUMMARY_REACHABLE"`,
      ],
      { env: { ...process.env, WORKFLOW_MODE: 'lite' } },
    );
    expect(prRoute).toContain('strategy=lite-artifacts');
    expect(prRoute).toContain('generic=false');

    const neutralizedCloseout = closeoutContract?.replace(
      '[ "$WORKFLOW_MODE" = "lite" ]',
      '[ "$WORKFLOW_MODE" = "__neutralized__" ]',
    );
    const { stdout: rejectedCloseout } = await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${neutralizedCloseout}\nprintf 'pre=%s|approval=%s' "${'${PRE_APPROVAL[*]}'}" "$APPROVAL"`,
      ],
      { env: { ...process.env, WORKFLOW_MODE: 'lite' } },
    );
    expect(rejectedCloseout).not.toBe('pre=pr|approval=not_required');

    const neutralizedPr = prContract?.replace(
      '[ "$WORKFLOW_MODE" = "lite" ]',
      '[ "$WORKFLOW_MODE" = "__neutralized__" ]',
    );
    const { stdout: rejectedPr } = await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${neutralizedPr}\nprintf 'strategy=%s|generic=%s' "$PR_SUMMARY_STRATEGY" "$GENERIC_SUMMARY_REACHABLE"`,
      ],
      { env: { ...process.env, WORKFLOW_MODE: 'lite' } },
    );
    expect(rejectedPr).toBe('strategy=summary-md|generic=true');

    for (const [name, content] of [
      ['summary', summary],
      ['document', document],
    ] as const) {
      expect(content, name).toMatch(
        /lite[\s\S]{0,500}Summary[\s\S]{0,180}Decisions[\s\S]{0,180}Assumptions[\s\S]{0,180}Out of Scope[\s\S]{0,180}Validation Criteria/i,
      );
      expect(content, name).toMatch(
        /implementation\.md[\s\S]{0,220}(?:shipped results|what actually shipped)/i,
      );
      expect(content, name).toMatch(
        /discovery\.md[\s\S]{0,120}spec\.md[\s\S]{0,120}design\.md[\s\S]{0,160}absent/i,
      );
    }
    const liteSummarySources = summary.slice(
      summary.indexOf('**Lite section sources:**'),
      summary.indexOf('**Non-lite section sources:**'),
    );
    for (const source of [
      'Summary',
      'Decisions',
      'Assumptions',
      'Out of Scope',
      'Validation Criteria',
      'implementation.md',
    ]) {
      expect(liteSummarySources).toContain(source);
    }
    expect(liteSummarySources).not.toMatch(/discovery\.md|spec\.md|design\.md/);
    expect(liteSummarySources.replace('`Assumptions`', '')).not.toContain(
      '`Assumptions`',
    );
    expect(readDeclaredVersion(summary)).toBe('1.5.12');
    expect(readDeclaredVersion(document)).toBe('1.8.20');
  });

  it('routes lite projects through progress and next', async () => {
    const [progress, next, planWriting] = await Promise.all([
      readRepoFile('.agents/skills/oat-project-progress/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-next/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-plan-writing/SKILL.md'),
    ]);

    const progressLite = progress.slice(
      progress.indexOf('**Lite mode (`oat_workflow_mode: lite`):**'),
    );
    const nextLite = next.slice(
      next.indexOf('**Lite Mode:**'),
      next.indexOf('### Step 4:'),
    );

    expect(progressLite).toContain('`oat-project-lite`');
    expect(nextLite).toContain('`oat-project-lite`');
    expect(progress).toMatch(
      /Start a new project[\s\S]{0,500}oat-project-lite/,
    );
    expect(progress).toMatch(/Workflow:[\s\S]{0,500}oat-project-lite/);
    expect(next).toMatch(
      /projects` array is empty[\s\S]{0,500}oat-project-lite/,
    );
    expect(planWriting).toMatch(
      /plan-producing workflows[\s\S]{0,240}lite planning/i,
    );
    expect(planWriting).toContain(
      'oat_plan_source: spec-driven | quick | imported | lite',
    );
  });

  it('makes reviewer and implementer contracts mode-aware for lite', async () => {
    const [reviewer, implementer, phaseExecution] = await Promise.all([
      readRepoFile('.agents/agents/oat-reviewer.md'),
      readRepoFile('.agents/agents/oat-phase-implementer.md'),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/phase-execution.md',
      ),
    ]);

    expect(reviewer).toContain(
      '`spec-driven` | `quick` | `import` | `lite` | `brief` | `goal`',
    );
    expect(reviewer).toMatch(
      /\*\*lite\*\*:[\s\S]{0,260}`plan\.md`[\s\S]{0,260}absent by design/i,
    );
    for (const section of [
      'Summary',
      'Decisions',
      'Assumptions',
      'Out of Scope',
      'Validation Criteria',
    ]) {
      expect(reviewer).toMatch(
        new RegExp(`lite[^\\n]*${section}|${section}[^\\n]*lite`, 'i'),
      );
    }
    expect(reviewer).toMatch(
      /Product Behavior and\/or\s+Technical Design[\s\S]{0,180}minimal[\s\S]{0,120}product[\s\S]{0,120}technical[\s\S]{0,120}both/i,
    );
    expect(implementer).toMatch(
      /`lite`: read the whole plan\.md requirements contract:[\s\S]{0,200}Summary, Decisions, Assumptions, Out of Scope, and Validation[\s\S]{0,40}Criteria/i,
    );
    expect(implementer).toContain(
      '`spec-driven`, `quick`, `import`, `lite`, `brief`, or `goal`',
    );
    expect(implementer).toMatch(
      /`lite`: read the whole plan\.md requirements contract: the assigned phase/i,
    );
    expect(implementer).toMatch(
      /Product Behavior and\/or Technical Design selected by its[\s\S]{0,120}`minimal`, `product`, `technical`, or `both`/i,
    );
    const selfReview = implementer.slice(
      implementer.indexOf('### 3. Phase-Wide Self-Review'),
      implementer.indexOf('### 4. Return Implementation Report'),
    );
    expect(selfReview).toMatch(
      /requirements source selected by workflow[\s\S]{0,80}mode/i,
    );
    expect(selfReview).toMatch(
      /`lite`:[^\n]*complete `plan\.md` requirements contract loaded at phase start/i,
    );
    expect(selfReview).toMatch(
      /`spec-driven`:[^\n]*`plan\.md`[^\n]*`design\.md`[^\n]*`spec\.md`/i,
    );
    expect(selfReview).toMatch(
      /`quick`:[^\n]*`plan\.md`[^\n]*`discovery\.md`[^\n]*design\/spec when present/i,
    );
    expect(selfReview).toMatch(
      /`import`:[^\n]*`plan\.md`[^\n]*imported plan[^\n]*design\/spec when present/i,
    );
    expect(phaseExecution).toContain(
      'workflow_mode: {spec-driven|quick|import|lite|brief|goal}',
    );
  });

  const planWritingProofContract =
    '.agents/skills/oat-project-plan-writing/SKILL.md';
  it.each([
    [
      'the shared rule',
      planWritingProofContract,
      /Choose proof proportionate to the observable risk of each task or phase/i,
    ],
    [
      'the available strategies',
      planWritingProofContract,
      /Supported\s+strategies include test-first development, characterization-first work,\s+implementation followed by a focused regression, static or build checks, and\s+manual or computer-use visual proof/i,
    ],
    [
      'fail-capable behavioral evidence',
      planWritingProofContract,
      /Every behavioral change has at least one proof that fails without the change/i,
    ],
    [
      'ordinary wording and stricter tiebreakers',
      planWritingProofContract,
      /That assertion suffices for ordinary wording changes,\s+subject to the stricter tiebreakers below/i,
    ],
    [
      'limits on static proof',
      planWritingProofContract,
      /Static or build checks alone are sufficient only when the change cannot alter\s+runtime behavior/i,
    ],
    [
      'a pre-fix reproduction',
      planWritingProofContract,
      /bug fix preserves a pre-fix reproduction/i,
    ],
    [
      'visual proof',
      planWritingProofContract,
      /user-interface change requires visual proof/i,
    ],
    [
      'assurance controls',
      planWritingProofContract,
      /assurance-sensitive contracts require reproduction-grade negative and valid\s+controls/i,
    ],
    [
      'characterization-first refactoring',
      planWritingProofContract,
      /Refactors default to characterization-first unless existing tests already\s+cover the preserved behavior/i,
    ],
    [
      'negative search for deletions',
      planWritingProofContract,
      /Deletions require a negative search/i,
    ],
    [
      'Lite loading the rule before writing',
      '.agents/skills/oat-project-lite/SKILL.md',
      /### Step 3: Author the Single-Phase Plan\s+Load `oat-project-plan-writing\/SKILL\.md` before writing the plan/i,
    ],
    [
      'brief and goal exit evidence',
      '.agents/skills/oat-project-brief/references/brief-contract.md',
      /In `\*\*Exit evidence:\*\*`, apply the proportionate proof rule in\s+`oat-project-plan-writing\/SKILL\.md`/i,
    ],
    [
      'conditional test cases in the spec-driven plan',
      '.agents/skills/oat-project-plan/SKILL.md',
      /Test cases \(when the chosen strategy uses tests\)/i,
    ],
    [
      'preserving the imported proof',
      '.agents/skills/oat-project-import-plan/SKILL.md',
      /Keep the source plan's proof and name its strategy and rationale in Verify/i,
    ],
    [
      'the review locations',
      '.agents/agents/oat-reviewer.md',
      /Look for the strategy in the task's Verify step, the brief or goal phase's\s+Exit evidence, or Lite's `Implementation and Proof Strategy` block/i,
    ],
    [
      'review on existing verification commands',
      '.agents/agents/oat-reviewer.md',
      /If Verify or Exit evidence gives only a command, review that command and\s+its results without making the missing strategy line a finding/i,
    ],
    [
      'review of manual plan proof',
      '.agents/agents/oat-reviewer.md',
      /For plan: tasks have an exact verification command or `manual:` proof with an expected observation/i,
    ],
    [
      'the applicable Lite strategy block',
      '.agents/agents/oat-reviewer.md',
      /An\s+applicable Lite strategy block must state the strategy and justify it\./i,
    ],
  ])('pins proportionate proof guidance for %s', async (_label, path, rule) => {
    expect(await readRepoFile(path)).toMatch(rule);
  });

  it.each([
    [
      '.agents/skills/oat-repo-improve/SKILL.md',
      'ordered steps, tests, machine-checkable verification',
      'proof proportionate to each task’s risk as defined in `oat-project-plan-writing`',
    ],
    [
      '.agents/skills/oat-repo-improve/references/plan-template.md',
      '- Tests to add or change, with exact paths and named cases.',
      'When the chosen strategy uses tests, give exact test paths and case names. Otherwise name the static, build, or `manual:` proof.',
    ],
  ])(
    'uses proportionate proof for external plans in %s',
    async (path, retired, guidance) => {
      const content = await readRepoFile(path);

      expect(content).not.toContain(retired);
      expect(content).toContain(guidance);
    },
  );

  it('keeps the retired TDD default out of the plan skill description', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-project-plan/SKILL.md',
    );

    expect(content).not.toMatch(/^description:.*\bTDD tasks\b/im);
  });

  it.each([
    ['plan', 'TDD discipline'],
    ['implement', 'TDD discipline'],
    ['import-plan', 'Step structure (RED/GREEN/Refactor/Verify/Commit)'],
  ])(
    'removes the former test-first prescription from %s',
    async (skill, wording) => {
      const content = await readRepoFile(
        `.agents/skills/oat-project-${skill}/SKILL.md`,
      );
      expect(content.toLowerCase()).not.toContain(wording.toLowerCase());
    },
  );

  it('preserves Lite proof and legacy command-only review contracts', async () => {
    const [
      reviewer,
      implementer,
      implementWorkflow,
      phaseExecution,
      autonomy,
      template,
    ] = await Promise.all([
      readRepoFile('.agents/agents/oat-reviewer.md'),
      readRepoFile('.agents/agents/oat-phase-implementer.md'),
      readRepoFile('.agents/skills/oat-project-implement/SKILL.md'),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/phase-execution.md',
      ),
      readRepoFile('.agents/docs/autonomy-contract.md'),
      readRepoFile('.oat/templates/plan-lite.md'),
    ]);

    expect(template).toContain('**Implementation and Proof Strategy:**');
    expect(template).toMatch(
      /Strategy:[\s\S]{0,180}Observable risk:[\s\S]{0,180}Why proportionate:/i,
    );
    expect(template).not.toMatch(/Write test \(RED\)|Implement \(GREEN\)/i);
    expect(reviewer).toMatch(
      /evidence matches the declared strategy[\s\S]{0,160}capable of failing when the claim is false/i,
    );
    expect(reviewer).toMatch(/absence of an automated\s+test alone is not/i);

    const proofStrategyFinding = (plan: string): boolean => {
      const declared = plan.includes('**Implementation and Proof Strategy:**');
      if (!declared) return !/\*\*Verification:\*\*\s*\S+/.test(plan);

      return ![
        /^Strategy:[ \t]*\S+/m,
        /^Observable risk:[ \t]*\S+/m,
        /^Why proportionate:[ \t]*\S+/m,
      ].every((pattern) => pattern.test(plan));
    };
    const liteMissingDeclaredStrategy = [
      '# Lite Plan',
      '**Implementation and Proof Strategy:**',
      'Strategy:',
      'Observable risk: stale behavior',
      'Why proportionate: focused control',
      '**Verification:** pnpm test',
    ].join('\n');
    const validQuickVerification = [
      '# Quick Plan',
      '**Verification:** pnpm test',
    ].join('\n');

    expect(proofStrategyFinding(liteMissingDeclaredStrategy)).toBe(true);
    expect(proofStrategyFinding(validQuickVerification)).toBe(false);
    expect(implementer).toMatch(
      /declared implementation and proof strategy without[\s\S]{0,80}silently substituting TDD/i,
    );
    expect(autonomy).toMatch(
      /^\| IMPLEMENT-20\s+\|\s+`oat-project-implement`[\s\S]*computer-use capability[\s\S]*explicit proof boundary[\s\S]*deferred-but-verified/m,
    );
    expect(implementWorkflow).toMatch(
      /manual\/visual proof[\s\S]{0,80}`IMPLEMENT-20`[\s\S]{0,80}phase-execution\.md/i,
    );
    for (const executor of [phaseExecution, implementer]) {
      expect(executor).toMatch(/effective runtime tool\s+catalog/i);
      expect(executor).toMatch(/computer-use capability/i);
      expect(executor).toContain('`IMPLEMENT-20 unverified proof boundary`');
      expect(executor).toMatch(
        /before\s+committing\s+the\s+task\s+or\s+marking\s+the\s+task\s+or\s+phase\s+complete/i,
      );
      expect(executor).toMatch(/deferred-but-verified/i);
    }
    const implementerProofBoundary = implementer.slice(
      implementer.indexOf('For required manual or visual proof'),
      implementer.indexOf('4. Implement only that task.'),
    );
    expect(implementerProofBoundary).toMatch(
      /available\s+computer-use[\s\S]{0,100}record the performed proof/i,
    );
    expect(implementerProofBoundary).toMatch(
      /no available executor[\s\S]{0,180}before\s+committing\s+the\s+task[\s\S]{0,120}phase complete/i,
    );
    expect(implementerProofBoundary).toMatch(
      /OAT_AUTONOMOUS=1[\s\S]{0,100}return\s+`BLOCKED`[\s\S]{0,140}IMPLEMENT-20 unverified proof boundary/i,
    );
    expect(implementerProofBoundary).toMatch(
      /interactive run[\s\S]{0,80}return\s+`NEEDS_CONTEXT`[\s\S]{0,140}operator\s+to\s+execute\s+the\s+criterion\s+or\s+direct/i,
    );

    const proofDisposition = (
      autonomous: boolean,
      executorAvailable: boolean,
    ): 'performed' | 'BLOCKED' | 'NEEDS_CONTEXT' => {
      if (executorAvailable) return 'performed';
      return autonomous ? 'BLOCKED' : 'NEEDS_CONTEXT';
    };
    expect(proofDisposition(true, false)).toBe('BLOCKED');
    expect(proofDisposition(false, false)).toBe('NEEDS_CONTEXT');
    expect(proofDisposition(true, true)).toBe('performed');
    expect(readDeclaredVersion(implementWorkflow)).toBe('2.3.34');
    expect(readDeclaredVersion(implementer)).toBe('1.1.12');
  });

  it('keeps lite review and PR prerequisites reduced but explicit', async () => {
    const [review, prFinal, prProgress] = await Promise.all([
      readRepoFile('.agents/skills/oat-project-review-provide/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-pr-final/SKILL.md'),
      readRepoFile('.agents/skills/oat-project-pr-progress/SKILL.md'),
    ]);

    expect(review).toMatch(
      /Required for code review[\s\S]{0,800}`lite`:[^\n]*`plan\.md`[^\n]*`implementation\.md`/i,
    );
    expect(review).toMatch(
      /reviewing `plan` in `lite` mode requires only `plan\.md`/i,
    );
    expect(review).toContain('- Workflow mode: {WORKFLOW_MODE}');
    expect(review).toMatch(
      /lite[\s\S]{0,500}Summary[\s\S]{0,300}Decisions[\s\S]{0,300}Assumptions[\s\S]{0,300}Out of Scope[\s\S]{0,300}Validation Criteria/i,
    );
    expect(prFinal).toMatch(/lite[\s\S]{0,260}reduced assurance/i);
    expect(prProgress).toContain(
      'Summary, Decisions, Assumptions, Out of Scope, and Validation Criteria in plan.md for lite',
    );
  });

  it('folds lite brainstorm updates into plan.md only', async () => {
    const content = await readRepoFile(
      '.agents/skills/oat-brainstorm/SKILL.md',
    );
    const contract = content.match(
      /# BEGIN LITE FOLD-BACK CONTRACT\n([\s\S]*?)# END LITE FOLD-BACK CONTRACT/,
    )?.[1];
    const promotionContract = content.match(
      /# BEGIN LITE PROJECT PROMOTION CONTRACT\n([\s\S]*?)# END LITE PROJECT PROMOTION CONTRACT/,
    )?.[1];
    expect(contract).toBeDefined();
    expect(promotionContract).toBeDefined();
    expect(content).toMatch(
      /\| lite\s+\| none \/ closed\s+\| `oat-project-lite`/,
    );
    expect(contract).toContain('ARTIFACT_PATH="$ACTIVE_PROJECT/plan.md"');
    expect(content).toContain('## Brainstorming Update');

    const root = await mkdtemp(join(tmpdir(), 'oat-lite-fold-back-'));
    tempDirs.push(root);
    await writeFile(join(root, 'plan.md'), '# Plan\n\n## Phase 1\n', 'utf8');
    await writeFile(
      join(root, 'state.md'),
      'oat_workflow_mode: lite\n',
      'utf8',
    );
    await writeFile(
      join(root, 'implementation.md'),
      '# Implementation\n',
      'utf8',
    );
    await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${contract}\nprintf '\\n## Brainstorming Update\\n\\nA bounded update.\\n' >> "$ARTIFACT_PATH"`,
      ],
      {
        env: {
          ...process.env,
          ACTIVE_PROJECT: root,
          ACTIVE_PROJECT_MODE: 'lite',
        },
      },
    );

    expect(await readFile(join(root, 'plan.md'), 'utf8')).toContain(
      '## Brainstorming Update',
    );
    await expect(
      readFile(join(root, 'discovery.md'), 'utf8'),
    ).rejects.toThrow();

    const promotedRoot = await mkdtemp(join(tmpdir(), 'oat-lite-promotion-'));
    tempDirs.push(promotedRoot);
    const { stdout: promotion } = await execFileAsync(
      '/bin/bash',
      [
        '-c',
        `${promotionContract}\nprintf 'next=%s\\nplan=%s\\n' "$NEXT_SKILL" "$LITE_PLAN_PATH"`,
      ],
      {
        env: {
          ...process.env,
          PROMOTION_MODE: 'lite',
          PROMOTED_PROJECT: promotedRoot,
        },
      },
    );
    expect(promotion).toContain('next=oat-project-lite');
    expect(promotion).toContain(`plan=${join(promotedRoot, 'plan.md')}`);
    expect(await readFile(join(promotedRoot, 'plan.md'), 'utf8')).toContain(
      '## Validation Criteria',
    );
    await expect(
      readFile(join(promotedRoot, 'discovery.md'), 'utf8'),
    ).rejects.toThrow();

    await writeFile(join(promotedRoot, 'plan.md'), 'preserved plan\n', 'utf8');
    await execFileAsync('/bin/bash', ['-c', promotionContract ?? 'exit 1'], {
      env: {
        ...process.env,
        PROMOTION_MODE: 'lite',
        PROMOTED_PROJECT: promotedRoot,
      },
    });
    expect(await readFile(join(promotedRoot, 'plan.md'), 'utf8')).toBe(
      'preserved plan\n',
    );

    const neutralizedPromotion = promotionContract?.replace(
      '[ "$PROMOTION_MODE" = "lite" ]',
      '[ "$PROMOTION_MODE" = "__neutralized__" ]',
    );
    const rejectedRoot = await mkdtemp(join(tmpdir(), 'oat-lite-rejected-'));
    tempDirs.push(rejectedRoot);
    const { stdout: rejectedPromotion } = await execFileAsync(
      '/bin/bash',
      ['-c', `${neutralizedPromotion}\nprintf 'next=%s' "$NEXT_SKILL"`],
      {
        env: {
          ...process.env,
          PROMOTION_MODE: 'lite',
          PROMOTED_PROJECT: rejectedRoot,
        },
      },
    );
    expect(rejectedPromotion).not.toBe('next=oat-project-lite');
    await expect(
      readFile(join(rejectedRoot, 'plan.md'), 'utf8'),
    ).rejects.toThrow();
  });

  it('exposes lite from every declared project-entry surface', async () => {
    const checks = [
      [
        '.agents/skills/oat-docs/SKILL.md',
        /three main approaches[\s\S]{0,800}lite/i,
      ],
      [
        '.agents/skills/oat-project-capture/SKILL.md',
        /started any work[\s\S]{0,180}oat-project-lite/i,
      ],
      [
        '.agents/skills/oat-pjm-review-backlog/SKILL.md',
        /recommended project mode[^\n]*oat-project-lite/i,
      ],
      [
        '.agents/skills/oat-project-discover/SKILL.md',
        /no active project[^\n]*oat-project-lite/i,
      ],
    ] as const;

    for (const [path, pattern] of checks) {
      expect(await readRepoFile(path), path).toMatch(pattern);
    }

    const autonomous = await readRepoFile(
      '.agents/skills/oat-project-autonomous/SKILL.md',
    );
    const persistedLiteResumeFixture = [
      'oat_workflow_mode: lite',
      'oat_phase: plan',
      'oat_phase_status: in_progress',
      'oat_ready_for: null',
    ].join('\n');
    const persistedState = Object.fromEntries(
      persistedLiteResumeFixture
        .split('\n')
        .map((line) => line.split(/:\s*/, 2)),
    );
    const routeTable = autonomous.slice(
      autonomous.indexOf('| Persisted state'),
      autonomous.indexOf('### Step 2:'),
    );
    const liteResumeRoute = routeTable.match(
      /\| Lite plan incomplete\s+\| `([^`]+)`/,
    )?.[1];
    const resolvedResumeRoute =
      persistedState.oat_workflow_mode === 'lite' &&
      persistedState.oat_phase === 'plan' &&
      persistedState.oat_phase_status === 'in_progress'
        ? liteResumeRoute
        : undefined;
    expect(resolvedResumeRoute).toBe('oat-project-lite');
    const neutralizedState = {
      ...persistedState,
      oat_workflow_mode: 'quick',
    };
    expect(
      neutralizedState.oat_workflow_mode === 'lite' &&
        neutralizedState.oat_phase === 'plan' &&
        neutralizedState.oat_phase_status === 'in_progress'
        ? liteResumeRoute
        : undefined,
    ).toBeUndefined();
    expect(autonomous).toMatch(/Lite:[\s\S]{0,220}single-sitting/i);
    expect(autonomous).toMatch(/Lite plan incomplete[^\n]*`oat-project-lite`/);
    expect(autonomous).toContain(
      'Workflow mode: {lite | brief | quick | spec-driven}',
    );
    expect(autonomous).not.toMatch(
      /ALLOWED Activities[\s\S]*Selecting quick or spec-driven/,
    );
    expect(autonomous).not.toMatch(
      /Success Criteria[\s\S]*Quick\/spec-driven selection/,
    );
  });

  it('guards workflow-mode inventories against omitting lite', async () => {
    const repoRoot = join(process.cwd(), '..', '..');
    const skillRoot = join(repoRoot, '.agents', 'skills');
    const agentRoot = join(repoRoot, '.agents', 'agents');
    const files = [
      ...(await readdir(skillRoot, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(skillRoot, entry.name, 'SKILL.md')),
      ...(await readdir(agentRoot, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => join(agentRoot, entry.name)),
    ];
    const inventoryPatterns = [
      /quick\s+(?:or|vs\.?|versus|compared (?:with|to))\s+spec-driven/i,
      /spec-driven\s+(?:or|vs\.?|versus|compared (?:with|to))\s+quick/i,
      /quick\/import/i,
      /oat-project-quick-start.*oat-project-spec-driven|oat-project-spec-driven.*oat-project-quick-start/i,
    ];
    for (const survivor of [
      'quick vs spec-driven',
      'spec-driven versus quick',
      'quick compared with spec-driven',
    ]) {
      expect(inventoryPatterns.some((pattern) => pattern.test(survivor))).toBe(
        true,
      );
    }
    const allowlist = [
      'reviewing `design` in `quick/import` mode requires only `discovery.md`',
      'oat_workflow_mode: quick` or `oat_workflow_mode: import',
      'Convert a quick/import workflow project into a Spec-Driven OAT lifecycle project',
    ];
    const violations: string[] = [];

    for (const file of files) {
      const content = await readFile(file, 'utf8');
      for (const [index, line] of content.split('\n').entries()) {
        if (
          inventoryPatterns.some((pattern) => pattern.test(line)) &&
          !/lite|oat-project-lite/i.test(line) &&
          !allowlist.some((allowed) => line.includes(allowed))
        ) {
          violations.push(`${file}:${index + 1}:${line}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});

describe('brief mode skill contracts', () => {
  it('exposes brief from every declared project-entry surface', async () => {
    const checks = [
      [
        '.agents/skills/oat-docs/SKILL.md',
        /three main approaches[\s\S]{0,800}oat-project-brief/i,
      ],
      [
        '.agents/skills/oat-project-capture/SKILL.md',
        /started any work[^\n]*oat-project-brief/i,
      ],
      [
        '.agents/skills/oat-pjm-review-backlog/SKILL.md',
        /recommended project mode[^\n]*oat-project-brief/i,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /Start a new project[\s\S]{0,500}oat-project-brief/,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /Workflow:[\s\S]{0,500}oat-project-brief/,
      ],
      [
        '.agents/skills/oat-project-next/SKILL.md',
        /projects` array is empty[\s\S]{0,500}oat-project-brief/,
      ],
      [
        '.agents/skills/oat-project-spec-driven/SKILL.md',
        /Quick, lite, brief, goal, and freestyle projects[\s\S]{0,120}start from their entry skills[\s\S]{0,120}`oat-project-brief`/,
      ],
      [
        '.agents/skills/oat-project-plan/SKILL.md',
        /\*\*`brief`\*\*: \*\*Stop\.\*\*[^\n]*owned by `oat-project-brief`/,
      ],
      [
        '.agents/skills/oat-project-autonomous/SKILL.md',
        /or `oat-project-brief` for brief;\s+these four entry routes/,
      ],
    ] as const;

    for (const [path, pattern] of checks) {
      expect(await readRepoFile(path), path).toMatch(pattern);
    }

    const autonomous = await readRepoFile(
      '.agents/skills/oat-project-autonomous/SKILL.md',
    );
    const routeTable = autonomous.slice(
      autonomous.indexOf('| Persisted state'),
      autonomous.indexOf('### Step 2:'),
    );
    const briefResumeRoute = routeTable.match(
      /\| Brief not yet reviewed and approved\s+\| `([^`]+)`/,
    )?.[1];
    expect(briefResumeRoute).toBe('oat-project-brief');
    expect(autonomous).toMatch(/Brief:[\s\S]{0,220}one delivery/i);
    expect(autonomous).toContain(
      'Workflow mode: {lite | brief | quick | spec-driven}',
    );
  });

  it('guards workflow-mode inventories against omitting brief', async () => {
    // Any line that already lists quick, spec-driven, and lite together is a
    // mode inventory; adding a fifth mode means each of them names brief too.
    const repoRoot = join(process.cwd(), '..', '..');
    const skillRoot = join(repoRoot, '.agents', 'skills');
    const agentRoot = join(repoRoot, '.agents', 'agents');
    const files = [
      ...(await readdir(skillRoot, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(skillRoot, entry.name, 'SKILL.md')),
      ...(await readdir(agentRoot, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => join(agentRoot, entry.name)),
    ];
    // The discover model-invocation gate (frontmatter description and the two
    // gate paragraphs) was exempted when brief landed in p05; Step 1 of that
    // skill routes a brief project to `oat-project-brief` instead.
    const allowlist = [
      'Do NOT auto-invoke for new ideas or quick/lite-mode projects.',
      'If no active project exists, route to `oat-project-spec-driven` for spec-driven setup',
      'asks for a quick or lite workflow, or has an active quick/import/lite project',
    ];
    const isInventory = (line: string): boolean =>
      /quick/i.test(line) &&
      /spec-driven/i.test(line) &&
      /\blite\b/i.test(line);
    for (const [line, expected] of [
      ['spec-driven, quick, or lite', true],
      ['spec-driven or quick', false],
      ['a lite quick note without the third mode', false],
    ] as const) {
      expect(isInventory(line), line).toBe(expected);
    }
    const violations: string[] = [];

    for (const file of files) {
      let content: string;
      try {
        content = await readFile(file, 'utf8');
      } catch {
        continue;
      }
      for (const [index, line] of content.split('\n').entries()) {
        if (
          isInventory(line) &&
          !/\bbrief\b/i.test(line) &&
          !allowlist.some((allowed) => line.includes(allowed))
        ) {
          violations.push(`${file}:${index + 1}:${line}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('registers oat-project-brief as a gateable skill', async () => {
    const skill = await readRawRepoFile(
      '.agents/skills/oat-project-brief/SKILL.md',
    );
    expect(skill).toMatch(/^oat_gateable:\s*true\s*$/m);
    expect([...GATE_AWARE_SKILLS]).toContain('oat-project-brief');
  });

  it('makes reviewer and implementer contracts mode-aware for brief', async () => {
    const [reviewer, implementer, phaseExecution] = await Promise.all([
      readRepoFile('.agents/agents/oat-reviewer.md'),
      readRepoFile('.agents/agents/oat-phase-implementer.md'),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/phase-execution.md',
      ),
    ]);

    expect(reviewer).toMatch(
      /\*\*brief\*\*:[^\n]*`plan\.md`[^\n]*`implementation\.md`[^\n]*absent by design/i,
    );
    expect(reviewer).toContain(
      'oat-project-brief/references/brief-contract.md',
    );
    expect(implementer).toMatch(
      /`brief`: read the assigned `## Phase pNN:` block[\s\S]{0,120}\*\*Intent:\*\*[\s\S]{0,60}\*\*Exit evidence:\*\*/,
    );
    expect(implementer).toContain('## Brief Mode');
    expect(phaseExecution).toContain('#### Brief-Mode Phase Execution');
  });
});

describe('goal mode skill contracts', () => {
  it('exposes goal from every declared project-entry surface', async () => {
    const checks = [
      [
        '.agents/skills/oat-docs/SKILL.md',
        /three main approaches[\s\S]{0,900}oat-project-goal/i,
      ],
      [
        '.agents/skills/oat-project-capture/SKILL.md',
        /started any work[^\n]*oat-project-goal/i,
      ],
      [
        '.agents/skills/oat-pjm-review-backlog/SKILL.md',
        /recommended project mode[^\n]*oat-project-goal/i,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /Start a new project[\s\S]{0,600}oat-project-goal/,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /Workflow:[\s\S]{0,600}oat-project-goal/,
      ],
      [
        '.agents/skills/oat-project-next/SKILL.md',
        /projects` array is empty[\s\S]{0,600}oat-project-goal/,
      ],
      [
        '.agents/skills/oat-project-spec-driven/SKILL.md',
        /Quick, lite, brief, goal, and freestyle projects[\s\S]{0,120}start from their entry skills[\s\S]{0,160}`oat-project-goal`/,
      ],
      [
        '.agents/skills/oat-project-plan/SKILL.md',
        /\*\*`goal`\*\*: \*\*Stop\.\*\*[^\n]*owned by `oat-project-goal`/,
      ],
    ] as const;

    for (const [path, pattern] of checks) {
      expect(await readRepoFile(path), path).toMatch(pattern);
    }

    // Goal is deliberately not an autonomous entry route: each milestone's
    // approval, re-alignment and the terminal declaration need the user.
    const autonomous = await readRepoFile(
      '.agents/skills/oat-project-autonomous/SKILL.md',
    );
    const routeTable = autonomous.slice(
      autonomous.indexOf('| Persisted state'),
      autonomous.indexOf('### Step 2:'),
    );
    expect(routeTable).toMatch(
      /\| Existing goal project \(`oat_workflow_mode: goal`\)\s+\| Stop at a product-judgment boundary: goal is not autonomous/,
    );
    expect(autonomous).toMatch(
      /\*\*Goal is excluded\.\*\* Never select `goal`/,
    );
    expect(autonomous).toContain(
      'Workflow mode: {lite | brief | quick | spec-driven}',
    );
    expect(autonomous).not.toMatch(/Invoke[^\n]*`oat-project-goal` for goal/);
  });

  it('guards workflow-mode inventories against omitting goal', async () => {
    // Any line that already lists quick, spec-driven, lite, and brief together
    // is a mode inventory; adding a sixth mode means each of them names goal.
    const repoRoot = join(process.cwd(), '..', '..');
    const skillRoot = join(repoRoot, '.agents', 'skills');
    const agentRoot = join(repoRoot, '.agents', 'agents');
    const files = [
      ...(await readdir(skillRoot, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(skillRoot, entry.name, 'SKILL.md')),
      ...(await readdir(agentRoot, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => join(agentRoot, entry.name)),
    ];
    // oat-project-autonomous selects among the four autonomous modes and
    // excludes goal on purpose (its Step 2 says so); the oat-project-next line
    // wraps, and `goal` opens the following line.
    const allowlist = [
      '- Selecting lite, brief, quick, or spec-driven mode from the review-density rule.',
      'Invoke `oat-project-spec-driven` for spec-driven mode, `oat-project-quick-start` for quick, `oat-project-lite` for lite, or `oat-project-brief` for brief;',
      'Workflow mode: {lite | brief | quick | spec-driven}',
      '- ✅ Lite/brief/quick/spec-driven selection, when needed, recorded a review-density',
      'applies identically to `spec-driven`, `quick`, `import`, `lite`, `brief`, and',
    ];
    const isInventory = (line: string): boolean =>
      /quick/i.test(line) &&
      /spec-driven/i.test(line) &&
      /\blite\b/i.test(line) &&
      /\bbrief\b/i.test(line);
    for (const [line, expected] of [
      ['spec-driven, quick, lite, or brief', true],
      ['spec-driven, quick, or lite', false],
      ['a brief quick note without the other modes', false],
    ] as const) {
      expect(isInventory(line), line).toBe(expected);
    }
    const violations: string[] = [];

    for (const file of files) {
      let content: string;
      try {
        content = await readFile(file, 'utf8');
      } catch {
        continue;
      }
      for (const [index, line] of content.split('\n').entries()) {
        if (
          isInventory(line) &&
          !/\bgoal\b/i.test(line) &&
          !allowlist.some((allowed) => line.includes(allowed))
        ) {
          violations.push(`${file}:${index + 1}:${line}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('registers oat-project-goal as a gateable skill', async () => {
    const skill = await readRawRepoFile(
      '.agents/skills/oat-project-goal/SKILL.md',
    );
    expect(skill).toMatch(/^oat_gateable:\s*true\s*$/m);
    expect([...GATE_AWARE_SKILLS]).toContain('oat-project-goal');
  });

  it('makes reviewer and implementer contracts mode-aware for goal', async () => {
    const [reviewer, implementer, planAndResume, closeout] = await Promise.all([
      readRepoFile('.agents/agents/oat-reviewer.md'),
      readRepoFile('.agents/agents/oat-phase-implementer.md'),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/plan-and-resume.md',
      ),
      readRepoFile(
        '.agents/skills/oat-project-implement/references/completion-and-closeout.md',
      ),
    ]);

    expect(reviewer).toMatch(
      /\*\*goal\*\*: as \*\*brief\*\*, plus the canonical `## Milestones` table/,
    );
    expect(reviewer).toMatch(
      /In `goal` mode an integrated milestone or delivery review judges exactly the explicit ordered phase set/,
    );
    expect(implementer).toMatch(
      /- `goal`: everything `brief` reads, plus the `## Milestones` table/,
    );
    expect(implementer).toContain('## Goal Mode');
    expect(planAndResume).toContain('### Goal Projects');
    expect(closeout).toContain('### Goal Milestone Closeout');
  });
});

describe('freestyle mode skill contracts', () => {
  it('exposes freestyle from every declared project-entry surface', async () => {
    const checks = [
      [
        '.agents/skills/oat-docs/SKILL.md',
        /three main approaches[\s\S]{0,1100}oat-project-freestyle/i,
      ],
      [
        '.agents/skills/oat-project-capture/SKILL.md',
        /started any work[^\n]*oat-project-freestyle/i,
      ],
      [
        '.agents/skills/oat-pjm-review-backlog/SKILL.md',
        /recommended project mode[^\n]*oat-project-freestyle/i,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /Start a new project[\s\S]{0,700}oat-project-freestyle/,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /Workflow:[\s\S]{0,700}oat-project-freestyle/,
      ],
      [
        '.agents/skills/oat-project-next/SKILL.md',
        /projects` array is empty[\s\S]{0,700}oat-project-freestyle/,
      ],
      [
        '.agents/skills/oat-project-spec-driven/SKILL.md',
        /Quick, lite, brief, goal, and freestyle projects[\s\S]{0,120}start from their entry skills[\s\S]{0,200}`oat-project-freestyle`/,
      ],
      [
        '.agents/skills/oat-project-discover/SKILL.md',
        /decline this skill\. Offer[^\n]*`oat-project-freestyle`/,
      ],
    ] as const;

    for (const [path, pattern] of checks) {
      expect(await readRepoFile(path), path).toMatch(pattern);
    }
  });

  it('stops every lifecycle skill that reads the mode for a freestyle project', async () => {
    // Freestyle has no lifecycle workflow, so a skill that would otherwise
    // read it with the spec-driven default names it and stops.
    // Skills whose stop the ordering test below locates are checked there.
    const checks = [
      [
        '.agents/skills/oat-project-next/SKILL.md',
        /\*\*If `oat_workflow_mode` is `freestyle`:\*\*[^]*?Do not route to or invoke any\s+skill/,
      ],
      [
        '.agents/skills/oat-project-progress/SKILL.md',
        /\*\*Freestyle mode \(`oat_workflow_mode: freestyle`\):\*\* there is no next skill\./,
      ],
      [
        '.agents/skills/oat-project-plan/SKILL.md',
        /\*\*`freestyle`\*\*: \*\*Stop\.\*\*/,
      ],
      [
        '.agents/skills/oat-project-discover/SKILL.md',
        /- freestyle project: no lifecycle skill continues it/,
      ],
      [
        '.agents/skills/oat-project-implement/SKILL.md',
        /\*\*Freestyle projects\.\*\*[^]*?`WORKFLOW_MODE` is `freestyle`, stop there and write nothing: no synced pull/,
      ],
      [
        '.agents/skills/oat-project-quick-start/SKILL.md',
        /When `TARGET_MODE` is `freestyle`, stop before any write[^]*?promotion from freestyle is not supported/,
      ],
      [
        '.agents/skills/oat-project-review-receive-remote/SKILL.md',
        /records `oat_workflow_mode: freestyle`:\*\* stop\s+here, before the validation below, the PR fetch and any write/,
      ],
      [
        '.agents/skills/oat-project-autonomous/SKILL.md',
        /\| Existing freestyle project \(`oat_workflow_mode: freestyle`\)\s*\| Stop at a product-judgment boundary: freestyle has no lifecycle workflow/,
      ],
      [
        '.agents/skills/oat-project-review-provide/SKILL.md',
        /### Step 1\.6: Enforce Committed Artifact Baseline\s+\*\*Freestyle projects\.\*\*[^]*?stop before any write/,
      ],
      [
        '.agents/skills/oat-project-review-provide-remote/SKILL.md',
        /If the mode is `freestyle`, stop before posting anything/,
      ],
      [
        '.agents/skills/oat-project-review-receive/SKILL.md',
        /records `oat_workflow_mode: freestyle`:\*\* stop\s+before any write/,
      ],
      [
        '.agents/skills/oat-project-import-plan/SKILL.md',
        /When `TARGET_MODE` is `freestyle`, stop before any write[^]*?promotion from freestyle is not supported/,
      ],
    ] as const;

    for (const [path, pattern] of checks) {
      expect(await readRepoFile(path), path).toMatch(pattern);
    }
  });

  it('accepts the discovery design handoff and the explicit spec handoff in standalone spec', async () => {
    const discover = await readRepoFile(
      '.agents/skills/oat-project-discover/SKILL.md',
    );
    const spec = await readRepoFile('.agents/skills/oat-project-spec/SKILL.md');
    const discoveryTarget =
      /oat project complete-discovery [^\n]+ --ready-for (\S+)/.exec(
        discover,
      )?.[1];
    expect(discoveryTarget).toBe('oat-project-design');
    const readiness = spec.slice(
      spec.indexOf('### Step 1: Check Discovery Complete'),
      spec.indexOf('### Step 2: Read Discovery Document'),
    );
    expect(readiness).toContain('- `oat_status: complete`');
    expect(readiness).toContain(
      `- \`oat_ready_for\`: either \`${discoveryTarget}\` or \`oat-project-spec\``,
    );
  });

  it('advertises no project selector for active-project promotion', async () => {
    const promote = await readRepoFile(
      '.agents/skills/oat-project-promote-spec-driven/SKILL.md',
    );
    expect(getFrontmatterBlock(promote)).not.toMatch(/^argument-hint:/m);
  });

  it('normalizes the split conversation handoff to a document accepted by the CLI reader', async () => {
    const split = await readRepoFile(
      '.agents/skills/oat-project-split/SKILL.md',
    );
    const input = split.slice(
      split.indexOf('### Step 1: Resolve Split Plan'),
      split.indexOf('### Step 2: Run Split Orchestrator'),
    );
    const instructions = input
      .slice(0, input.indexOf('```json'))
      .replace(/\s+/g, ' ');
    expect(instructions).toContain(
      'normalize the confirmed in-conversation `SplitPayload`',
    );
    expect(instructions).toContain('active discovery project when no path was');
    expect(instructions).toContain(
      'Ask for the parent slug if it is still missing.',
    );
    expect(instructions).toContain(
      'If the list is missing or unclear, ask the user to confirm the child projects.',
    );
    expect(instructions).toContain(
      'Copy `origin` and `interactive` as top-level fields.',
    );
    expect(instructions).toContain(
      'Set `plan.parentSlug` to the resolved parent slug.',
    );
    expect(instructions).toContain(
      'Write the resolved child list to `plan.children` in dependency order',
    );
    expect(instructions).toContain(
      'Save the resulting JSON to a file the user can access across turns and pass that path to Step 2.',
    );

    const run = split
      .slice(
        split.indexOf('### Step 2: Run Split Orchestrator'),
        split.indexOf('### Step 3: Write Coordination Parent'),
      )
      .replace(/\s+/g, ' ');
    expect(run).toContain('oat project split run --plan-file "{plan-file}"');
    expect(run).toContain(
      'use `--non-interactive` or honor `OAT_NON_INTERACTIVE=1`',
    );
    expect(run).toContain(
      'a confirmed split with `origin: detected-mid-stream` or `origin: detected-convergence` must run from an interactive terminal.',
    );
    expect(run).toContain(
      "If the agent's shell has no TTY, keep the saved plan at a path the user can access across turns.",
    );
    expect(run).toContain(
      "Give the user the exact command with the file's absolute path",
    );
    expect(run).toContain('Continue after they report the result.');
    expect(split).toContain('scaffolds each child as a quick project');

    const example = /```json\n([\s\S]+?)\n```/.exec(input)?.[1];
    if (!example) throw new Error('Split skill has no plan document example');
    const root = await mkdtemp(join(tmpdir(), 'oat-split-example-'));
    try {
      const planFile = join(root, 'split-plan.json');
      await writeFile(planFile, example);
      const { stdout } = await execFileAsync(
        process.execPath,
        [
          join(process.cwd(), 'dist', 'index.js'),
          '--json',
          'project',
          'split',
          'validate-plan',
          '--plan-file',
          planFile,
        ],
        { env: { ...process.env, OAT_PROJECTS_ROOT: root } },
      );
      expect(JSON.parse(stdout)).toEqual({ ok: true });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('takes project paths and the scaffold scope from the CLI', async () => {
    const scaffold = await readRepoFile(
      '.agents/skills/oat-project-spec-driven/SKILL.md',
    );
    expect(scaffold).toContain(
      "Use the CLI's reported `Project path` and `Scope` in the summary.",
    );
    const confirmation = scaffold.slice(
      scaffold.indexOf('### Step 3: Confirm + Next Step'),
      scaffold.indexOf('## Success Criteria'),
    );
    expect(confirmation).toContain('Scope reported by the scaffold command');
    expect(confirmation).not.toContain('projects.defaultScope');
    expect(scaffold).not.toContain('.oat/projects/shared');

    for (const skill of ['spec', 'design', 'plan', 'promote-spec-driven']) {
      const content = await readRepoFile(
        `.agents/skills/oat-project-${skill}/SKILL.md`,
      );
      const resolve = content.slice(
        content.indexOf('### Step 0: Resolve Active Project'),
        content.indexOf(
          '### Step 1:',
          content.indexOf('### Step 0: Resolve Active Project'),
        ),
      );
      expect(resolve, skill).toContain('oat project list --json');
      expect(resolve, skill).toContain(
        "Use the selected entry's `path` as `PROJECT_PATH`",
      );
      expect(resolve, skill).not.toContain('.oat/projects/shared');
    }
  });

  it('includes spec in the exact-path plan commit only when planning changed it', async () => {
    const plan = await readRepoFile('.agents/skills/oat-project-plan/SKILL.md');
    const requirementIndex = plan.slice(
      plan.indexOf('### Step 10: Update Requirement Index'),
      plan.indexOf('### Step 10.1:'),
    );
    expect(requirementIndex).toContain(
      'whether you changed `spec.md` in this step as `SPEC_CHANGED=true`',
    );
    const commit = plan.slice(
      plan.indexOf('### Step 15: Commit Plan'),
      plan.indexOf('### Step 15.5:'),
    );
    expect(commit).toContain(
      'PROJECT_OUTPUT_PATHS=("$PROJECT_PATH/plan.md" "$PROJECT_PATH/state.md")',
    );
    expect(commit).toMatch(
      /if \[ "\$SPEC_CHANGED" = true \]; then\s+PROJECT_OUTPUT_PATHS\+=\("\$PROJECT_PATH\/spec\.md"\)\s+fi\s+OWNED_COMMIT_PATHS=\("\$\{PROJECT_OUTPUT_PATHS\[@\]\}"\)/,
    );
    expect(commit).toContain('-- "${OWNED_COMMIT_PATHS[@]}" || exit 1');
  });

  it('places each freestyle stop before the first step that writes or checks lifecycle artifacts', async () => {
    // A stop whose text exists but sits after a writing step does not stop
    // anything, so each stop must come before the named later markers.
    const checks: ReadonlyArray<
      readonly [path: string, stop: string, later: readonly string[]]
    > = [
      [
        '.agents/skills/oat-project-pr-progress/SKILL.md',
        'This is a freestyle project; OAT opens no PR for it.',
        [
          'oat config set activeProject',
          '### Step 0.5: Archive Residual Active Review Artifacts',
        ],
      ],
      [
        '.agents/skills/oat-project-pr-final/SKILL.md',
        'This is a freestyle project; OAT opens no PR for it.',
        [
          'oat config set activeProject',
          '### Step 0.5: Archive Residual Active Review Artifacts',
        ],
      ],
      [
        '.agents/skills/oat-project-summary/SKILL.md',
        'For `oat_workflow_mode: freestyle`, stop before reading or writing anything',
        [
          'oat config set activeProject',
          '### Step 1: Validate Implementation State',
        ],
      ],
      [
        '.agents/skills/oat-project-reconcile/SKILL.md',
        'If `WORKFLOW_MODE` is `freestyle`, stop before any write',
        [
          'oat config set activeProject',
          'test -f "$PROJECT_PATH/plan.md"',
          '### Step 1: Find Checkpoint',
        ],
      ],
      [
        '.agents/skills/oat-project-revise/SKILL.md',
        'If `WORKFLOW_MODE` is `freestyle`, stop before any write',
        ['oat config set activeProject', '### Step 1: Validate Project State'],
      ],
      [
        '.agents/skills/oat-project-import-plan/SKILL.md',
        'When `TARGET_MODE` is `freestyle`, stop before any write',
        [
          '### Step 0 (Preflight): Inherited Git State',
          'oat config set activeProject',
          '### Step 3: Normalize Into Canonical OAT plan.md',
        ],
      ],
      [
        '.agents/skills/oat-project-quick-start/SKILL.md',
        'When `TARGET_MODE` is `freestyle`, stop before any write',
        [
          '### Step 0 (Preflight): Inherited Git State',
          'oat project new "{project-name}" --mode quick',
          '### Step 1: Set Quick Workflow Metadata',
        ],
      ],
      [
        // Dispatch preflight can write state.md and the synced pull can
        // commit, so the stop sits in Step 0 before both.
        '.agents/skills/oat-project-implement/SKILL.md',
        '`WORKFLOW_MODE` is `freestyle`, stop there and write nothing',
        [
          'oat project pull "$PROJECT_PATH"',
          '### Route Loading Contract',
          '| `references/dispatch-and-dry-run.md`',
          '### Execution Order',
        ],
      ],
      [
        '.agents/skills/oat-project-design/SKILL.md',
        'If `WORKFLOW_MODE` is `freestyle`, stop here, before any template copy',
        [
          '### Step 1: Check Specification Complete',
          '### Step 2: Requirements Confirmation (folded spec authoring)',
          'oat template resolve',
          'oat internal commit-paths --identity',
        ],
      ],
      [
        '.agents/skills/oat-project-spec/SKILL.md',
        'If `WORKFLOW_MODE` is `freestyle`, stop here, before any template copy',
        [
          '### Step 1: Check Discovery Complete',
          'oat template resolve spec --output',
          'oat internal commit-paths --identity',
        ],
      ],
      [
        // The synced arrival pulls (review-provide can commit an adoption),
        // so each stop reads the mode before it (m01 J-1).
        '.agents/skills/oat-project-review-provide/SKILL.md',
        'When `WORKFLOW_MODE` is `freestyle`, stop there,',
        [
          'oat project pull "$PROJECT_PATH"',
          '### Step 1: Parse Arguments or Ask',
          '### Step 1.6: Enforce Committed Artifact Baseline',
        ],
      ],
      [
        '.agents/skills/oat-project-complete/SKILL.md',
        '`WORKFLOW_MODE` is `freestyle`, route to',
        [
          'SYNCED_ARCHIVE_ENTRY=$(node "$SYNCED_ARCHIVE_EXECUTE_SCRIPT"',
          '### Step 1.5: Closeout Invariant Gate',
        ],
      ],
      [
        '.agents/skills/oat-project-autonomous/SKILL.md',
        'When `WORKFLOW_MODE` is `freestyle`, stop there,',
        [
          'oat project pull "$PROJECT_PATH"',
          '### Step 0.5: Capability Detection and Tier Selection',
          '### Step 1: Detect the Persisted Entry State',
        ],
      ],
      [
        '.agents/skills/oat-project-review-receive-remote/SKILL.md',
        'records `oat_workflow_mode: freestyle`:** stop',
        [
          'Validation:',
          '### Step 1: Resolve PR Number',
          'npx agent-reviews --json --unresolved',
          'reviews/archived/remote-pr-',
          'oat internal commit-paths --identity',
        ],
      ],
    ];

    for (const [path, stop, later] of checks) {
      const content = await readRepoFile(path);
      const stopIndex = content.indexOf(stop);
      expect(stopIndex, `${path} freestyle stop`).toBeGreaterThanOrEqual(0);
      expect(
        content.indexOf(stop, stopIndex + stop.length),
        `${path} has one freestyle stop`,
      ).toBe(-1);
      for (const marker of later) {
        const markerIndex = content.indexOf(marker);
        expect(markerIndex, `${path} marker ${marker}`).toBeGreaterThan(0);
        expect(stopIndex, `${path}: stop before ${marker}`).toBeLessThan(
          markerIndex,
        );
      }
    }

    // import-plan adopts an existing project named at its Step 0.5 prompt, so
    // that branch checks the named project's mode before its pointer write.
    const importPlan = await readRepoFile(
      '.agents/skills/oat-project-import-plan/SKILL.md',
    );
    const branch = importPlan.indexOf('If no valid active project exists:');
    const promptedStop = importPlan.indexOf(
      'If `TARGET_MODE` is `freestyle`, stop here, before the pointer write',
      branch,
    );
    const pointerWrite = importPlan.indexOf(
      'oat config set activeProject "$TARGET_PROJECT_PATH"',
      branch,
    );
    expect(branch, 'import-plan Step 0.5 branch').toBeGreaterThan(0);
    expect(promptedStop, 'import-plan prompted-name stop').toBeGreaterThan(
      branch,
    );
    expect(
      promptedStop,
      'import-plan: prompted-name stop before the pointer write',
    ).toBeLessThan(pointerWrite);

    // quick-start scaffolds a named project, so that branch checks an
    // existing project's mode before `oat project new` runs.
    const quickStart = await readRepoFile(
      '.agents/skills/oat-project-quick-start/SKILL.md',
    );
    const quickBranch = quickStart.indexOf(
      'If no valid active project exists:',
    );
    const namedStop = quickStart.indexOf(
      'If `TARGET_MODE` is `freestyle`, stop here, before the scaffold below',
      quickBranch,
    );
    const scaffold = quickStart.indexOf(
      'oat project new "{project-name}" --mode quick',
      quickBranch,
    );
    expect(quickBranch, 'quick-start Step 0.5 branch').toBeGreaterThan(0);
    expect(namedStop, 'quick-start named-project stop').toBeGreaterThan(
      quickBranch,
    );
    expect(
      namedStop,
      'quick-start: named-project stop before the scaffold',
    ).toBeLessThan(scaffold);

    // With no active project and no name argument, the name is gathered and
    // checked before Step 0, whose manifest-only auto-commit can commit.
    const earlyName = quickStart.indexOf(
      'Resolve the name first when it is missing.',
    );
    const firstCommit = quickStart.indexOf(
      'oat internal commit-paths --identity',
    );
    expect(earlyName, 'quick-start early name resolution').toBeGreaterThan(0);
    expect(
      earlyName,
      'quick-start: name resolved before the first commit-capable step',
    ).toBeLessThan(firstCommit);
    expect(earlyName).toBeLessThan(
      quickStart.indexOf('### Step 0 (Preflight): Inherited Git State'),
    );

    // A project resolved by name in Step 0 is checked before its pointer is
    // written, in each skill whose stop follows that write in the text.
    for (const [path, guardText] of [
      [
        '.agents/skills/oat-project-implement/SKILL.md',
        'Run the freestyle check above on it first; a freestyle project stops there,',
      ],
      [
        '.agents/skills/oat-project-design/SKILL.md',
        'Run the freestyle check below on it first; a freestyle project stops there,',
      ],
      [
        '.agents/skills/oat-project-spec/SKILL.md',
        'Run the freestyle check below on it first; a freestyle project stops there,',
      ],
    ] as const) {
      const content = await readRepoFile(path);
      const guard = content.indexOf(guardText);
      const write = content.indexOf(
        'oat config set activeProject "$PROJECT_PATH"',
      );
      expect(guard, `${path} pointer-write guard`).toBeGreaterThan(0);
      expect(guard, `${path}: guard before the pointer write`).toBeLessThan(
        write,
      );
    }
  });

  it('runs the published quick-start freestyle blocks against the path `oat project new` scaffolds (m01 R3-5, R4-1, R4-2, R5-1)', async () => {
    const quickStart = await readRepoFile(
      '.agents/skills/oat-project-quick-start/SKILL.md',
    );
    const section = quickStart.slice(
      quickStart.indexOf('### Freestyle Projects'),
      quickStart.indexOf('### Step 0 (Preflight): Inherited Git State'),
    );
    const preStep0 = /```bash\n([\s\S]*?)```/.exec(section)?.[1];
    expect(preStep0, 'pre-Step-0 freestyle block').toBeDefined();
    const branch = quickStart.indexOf('If no valid active project exists:');
    const namedCheck = quickStart.indexOf(
      'Read the mode of an existing project at `NAMED_PATH` first',
      branch,
    );
    const scaffoldCall = quickStart.indexOf(
      'oat project new "{project-name}" --mode quick',
      branch,
    );
    expect(namedCheck, 'Step 0.5 named check').toBeGreaterThan(branch);
    expect(namedCheck, 'named check before the scaffold').toBeLessThan(
      scaffoldCall,
    );
    const step05 = /```bash\n([\s\S]*?)```/
      .exec(quickStart.slice(namedCheck, scaffoldCall))?.[1]
      ?.replace(/^ {2}/gm, '');
    expect(step05, 'Step 0.5 named block').toBeDefined();
    // Ordering: the pre-Step-0 block resolves the name before Step 0's first
    // commit-capable step.
    expect(quickStart.indexOf('NAMED_PATH=')).toBeLessThan(
      quickStart.indexOf('oat internal commit-paths --identity'),
    );
    // Run the published blocks verbatim; only the name placeholder is bound.
    const bind = (block: string, name = 'proj') =>
      block.replaceAll('{project-name}', name);
    const preStep0Script = `${bind(preStep0 as string)}\nprintf '%s\\n' "$TARGET_PATH" "$TARGET_MODE"\n`;
    const preStep0UnusedName = `${bind(preStep0 as string, 'unused')}\nprintf '%s\\n' "$TARGET_PATH" "$TARGET_MODE"\n`;
    const step05Script = `${bind(step05 as string)}\nprintf '%s\\n' "$NAMED_PATH" "$TARGET_MODE"\n`;

    const cli = join(process.cwd(), 'dist', 'index.js');
    const root = await mkdtemp(join(tmpdir(), 'oat-quick-named-'));
    try {
      const bin = join(root, 'bin');
      await mkdir(bin);
      await writeFile(
        join(bin, 'oat'),
        `#!/bin/bash\nexec node "${cli}" "$@"\n`,
        { mode: 0o755 },
      );
      const cases: Array<{
        label: string;
        scope?: string;
        projectsRoot?: string;
        expected: string;
      }> = [
        {
          label: 'shared',
          scope: 'shared',
          expected: '.oat/projects/shared/proj',
        },
        {
          label: 'local',
          scope: 'local',
          expected: '.oat/projects/local/proj',
        },
        // No configured scope: `oat project new` defaults to synced.
        { label: 'synced (default)', expected: '.oat/projects/synced/proj' },
        {
          label: 'local under records/shared/.',
          scope: 'local',
          projectsRoot: 'records/shared/.',
          expected: 'records/local/proj',
        },
      ];
      let index = 0;
      for (const testCase of cases) {
        index += 1;
        const repo = join(root, `repo-${index}`);
        const origin = join(root, `origin-${index}.git`);
        await execFileAsync('git', ['init', '-q', '--bare', origin]);
        await execFileAsync('git', ['init', '-q', repo]);
        const git = (...args: string[]) =>
          execFileAsync('git', args, { cwd: repo });
        await git('remote', 'add', 'origin', origin);
        await git(
          '-c',
          'user.email=test@example.com',
          '-c',
          'user.name=Test',
          'commit',
          '-q',
          '--allow-empty',
          '-m',
          'init',
        );
        const env = {
          ...process.env,
          HOME: join(root, 'home'),
          PATH: `${bin}:${process.env.PATH}`,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
          OAT_PROJECTS_DEFAULT_SCOPE: testCase.scope ?? '',
          OAT_PROJECTS_ROOT: testCase.projectsRoot ?? '',
        };
        const { stdout: scaffoldOut } = await execFileAsync(
          'node',
          [
            cli,
            '--json',
            'project',
            'new',
            'proj',
            '--mode',
            'freestyle',
            '--no-set-active',
            '--no-dashboard',
          ],
          { cwd: repo, env },
        );
        const scaffolded = (JSON.parse(scaffoldOut) as { projectPath: string })
          .projectPath;
        expect(scaffolded, `${testCase.label}: scaffold path`).toBe(
          testCase.expected,
        );
        const runBlock = async (script: string, cwd = repo) =>
          (
            await execFileAsync('/bin/bash', ['-c', script], { cwd, env })
          ).stdout
            .trim()
            .split('\n');
        // Step 0.5 reads only the named path, so it runs once per case; the
        // stale-pointer fallback of the pre-Step-0 block is exercised once.
        expect(
          await runBlock(step05Script),
          `${testCase.label}: Step 0.5 block`,
        ).toEqual([scaffolded, 'freestyle']);
        const pointers =
          index === 1 ? (['unset', 'stale'] as const) : (['unset'] as const);
        for (const pointer of pointers) {
          if (pointer === 'stale') {
            await mkdir(join(repo, '.oat/projects/shared/gone'), {
              recursive: true,
            });
            await execFileAsync(
              'node',
              [
                cli,
                'config',
                'set',
                'activeProject',
                '.oat/projects/shared/gone',
              ],
              { cwd: repo, env },
            );
          }
          expect(
            await runBlock(preStep0Script),
            `${testCase.label}, ${pointer} pointer: pre-Step-0 block`,
          ).toEqual([scaffolded, 'freestyle']);
        }
        // From a subdirectory (m01 R5-1): a valid repo-relative active
        // freestyle pointer wins over an unused name, and Step 0.5 still finds
        // the named freestyle project.
        const subdir = join(repo, 'src');
        await mkdir(subdir, { recursive: true });
        await execFileAsync(
          'node',
          [cli, 'config', 'set', 'activeProject', scaffolded],
          { cwd: repo, env },
        );
        expect(
          await runBlock(preStep0UnusedName, subdir),
          `${testCase.label}, subdirectory, active freestyle pointer: pre-Step-0 block`,
        ).toEqual([scaffolded, 'freestyle']);
        expect(
          await runBlock(step05Script, subdir),
          `${testCase.label}, subdirectory, named freestyle project: Step 0.5 block`,
        ).toEqual([scaffolded, 'freestyle']);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  describe('review-provide, complete and autonomous read the mode before the synced arrival (m01 J-1)', () => {
    const PROJECT = '.oat/projects/synced/proj';
    type Skill = 'review-provide' | 'complete' | 'autonomous';
    const SKILLS: Record<Skill, { path: string; paragraph: string }> = {
      'review-provide': {
        path: '.agents/skills/oat-project-review-provide/SKILL.md',
        paragraph: '**Freestyle projects.** Before the arrival pull below',
      },
      complete: {
        path: '.agents/skills/oat-project-complete/SKILL.md',
        paragraph:
          '**Freestyle projects.** Before the synced archive entry below',
      },
      autonomous: {
        path: '.agents/skills/oat-project-autonomous/SKILL.md',
        paragraph: '**Freestyle projects.** Before the synced pull below',
      },
    };

    function bashBlocks(text: string): string[] {
      return [...text.matchAll(/```bash\n([\s\S]*?)```/g)].map(
        (match) => match[1] as string,
      );
    }

    /** The mode read, the unchanged arrival after it, and any prefix. */
    async function blocks(skill: Skill): Promise<{
      prefix: string;
      modeRead: string;
      arrival: string;
      paragraph: string;
    }> {
      const content = await readRawRepoFile(SKILLS[skill].path);
      const at = content.indexOf(SKILLS[skill].paragraph);
      expect(at, `${skill} freestyle arrival paragraph`).toBeGreaterThan(0);
      const [modeRead, arrival] = bashBlocks(content.slice(at));
      expect(modeRead, `${skill} mode-read block`).toContain(
        'WORKFLOW_MODE=null',
      );
      expect(modeRead).not.toContain('oat project pull');
      // Autonomous resolves PROJECT_PATH in the block before the paragraph.
      const prefix =
        skill === 'autonomous'
          ? (bashBlocks(content.slice(0, at))
              .reverse()
              .find((block) => block.includes('PROJECT_PATH=')) ?? '')
          : '';
      return {
        prefix,
        modeRead: modeRead as string,
        arrival: arrival as string,
        paragraph: content.slice(at, content.indexOf('```bash', at)),
      };
    }

    const CONTINUES = 'oat-test: arrival continues';

    async function run(
      skill: Skill,
      options: {
        checkout?: string;
        record?: boolean;
        refMode?: string;
        lsRemote?: number;
      },
    ): Promise<{
      pulled: boolean;
      stopped: boolean;
      status: number;
      stderr: string;
    }> {
      const { prefix, modeRead, arrival } = await blocks(skill);
      const root = await mkdtemp(join(tmpdir(), `oat-${skill}-arrival-`));
      try {
        const bin = join(root, 'bin');
        await mkdir(bin);
        await mkdir(join(root, '.oat/projects/synced'), { recursive: true });
        if (options.checkout !== undefined) {
          await mkdir(join(root, PROJECT), { recursive: true });
          await writeFile(
            join(root, PROJECT, 'state.md'),
            `---\noat_workflow_mode: ${options.checkout}\n---\n`,
          );
        }
        if (options.record) {
          await writeFile(join(root, `${PROJECT}.json`), '{}\n');
        }
        await writeFile(
          join(bin, 'oat'),
          [
            '#!/bin/bash',
            'case "$1 $2" in',
            `  "config get") echo "${PROJECT}" ;;`,
            '  "project scope") echo synced ;;',
            '  "project status") sed -n "s/^oat_workflow_mode: //p" "$4/state.md" ;;',
            '  "project pull") echo pulled > "$PULL_MARK" ;;',
            'esac',
            '',
          ].join('\n'),
          { mode: 0o755 },
        );
        await writeFile(
          join(bin, 'git'),
          [
            '#!/bin/bash',
            'case "$1" in',
            '  rev-parse) echo "$STUB_ROOT" ;;',
            '  ls-remote)',
            '    code="${STUB_LS:-0}"',
            '    [ "$code" = 0 ] && printf "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\trefs/oat/projects/proj\\n"',
            // Like git, an absent ref exits 2 only under --exit-code.
            '    [ "$code" = 2 ] && [ "$2" != --exit-code ] && exit 0',
            '    exit "$code" ;;',
            '  fetch) exit 0 ;;',
            '  show)',
            '    [ "$2" = aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:state.md ] || exit 128',
            '    printf -- "---\\noat_workflow_mode: %s\\n---\\n" "$STUB_REF_MODE" ;;',
            'esac',
            '',
          ].join('\n'),
          { mode: 0o755 },
        );
        // Complete's arrival is its synced archive entry executor, which
        // pulls; stand in for it and pass every other node call through.
        await writeFile(
          join(bin, 'node'),
          [
            '#!/bin/bash',
            'case "$1" in',
            '  *execute-synced-archive-entry.mjs)',
            '    echo pulled > "$PULL_MARK"',
            '    printf \'{"status":"ok","route":"continue-active"}\\n\' ;;',
            `  *) exec "${process.execPath}" "$@" ;;`,
            'esac',
            '',
          ].join('\n'),
          { mode: 0o755 },
        );
        const mark = join(root, 'pulled');
        const env = {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          PULL_MARK: mark,
          STUB_ROOT: root,
          STUB_REF_MODE: options.refMode ?? 'quick',
          STUB_LS: String(options.lsRemote ?? 0),
          SKILL_DIR: join(
            process.cwd(),
            '..',
            '..',
            '.agents/skills/oat-project-complete',
          ),
        };
        const exec = async (script: string) => {
          try {
            const result = await execFileAsync('/bin/bash', ['-c', script], {
              cwd: root,
              env,
            });
            return { status: 0, stderr: result.stderr };
          } catch (error) {
            const failure = error as { code?: number; stderr?: string };
            return {
              status: failure.code ?? 1,
              stderr: String(failure.stderr ?? error),
            };
          }
        };
        // The skill stops at the freestyle stop or a failed read; only
        // otherwise does it run the arrival that follows. A marker after the
        // mode read, in the same shell, shows whether the block itself ended
        // execution: the stop message alone is not a stop.
        const read = await exec(
          `${prefix}\n${modeRead}\necho ${CONTINUES} >&2`,
        );
        const stopped = !read.stderr.includes(CONTINUES);
        if (stopped) {
          return { pulled: existsSync(mark), stopped, ...read };
        }
        const arrived = await exec(`${prefix}\n${arrival}`);
        return {
          pulled: existsSync(mark),
          stopped,
          status: arrived.status,
          stderr: read.stderr + arrived.stderr,
        };
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }

    for (const skill of Object.keys(SKILLS) as Skill[]) {
      it(`${skill}: a freestyle project stops before the arrival and other modes still arrive`, async () => {
        const { paragraph } = await blocks(skill);
        expect(paragraph.replace(/\s+/g, ' ')).toContain(
          skill === 'complete'
            ? 'Only an ordinary unpulled project gets: "Run `oat project pull <slug>` to bring it here."'
            : 'With no checkout here yet, add: "Run `oat project pull <slug>` to bring it here."',
        );

        const here = await run(skill, { checkout: 'freestyle', record: true });
        expect(here.stopped, `${skill}: freestyle checkout here stops`).toBe(
          true,
        );
        expect(here.status, here.stderr).toBe(0);
        expect(here.pulled, `${skill}: freestyle checkout here: no pull`).toBe(
          false,
        );
        expect(here.stderr).toContain(
          skill === 'complete'
            ? 'proj is a freestyle project; follow references/freestyle-completion.md before any arrival'
            : 'proj is a freestyle project; stopping before arrival',
        );

        const fromRef = await run(skill, { refMode: 'freestyle' });
        expect(fromRef.stopped, `${skill}: freestyle from the ref stops`).toBe(
          true,
        );
        expect(fromRef.status, fromRef.stderr).toBe(0);
        expect(
          fromRef.pulled,
          `${skill}: freestyle read from the ref: no pull`,
        ).toBe(false);
        expect(fromRef.stderr).toContain(
          skill === 'complete'
            ? 'proj is a freestyle project; follow references/freestyle-completion.md before any arrival'
            : 'proj is a freestyle project; stopping before arrival',
        );

        const quick = await run(skill, { refMode: 'quick' });
        expect(quick.stopped, `${skill}: quick does not stop`).toBe(false);
        expect(quick.status, quick.stderr).toBe(0);
        expect(quick.pulled, `${skill}: quick control: arrival runs`).toBe(
          true,
        );
        const quickHere = await run(skill, { checkout: 'quick', record: true });
        expect(
          quickHere.pulled,
          `${skill}: quick checkout here: arrival runs`,
        ).toBe(true);

        const failedLookup = await run(skill, { lsRemote: 128, record: true });
        expect(failedLookup.stopped, `${skill}: failed lookup stops`).toBe(
          true,
        );
        expect(failedLookup.status).toBe(1);
        expect(failedLookup.stderr).toContain(
          skill === 'complete'
            ? 'cannot look up terminal refs for proj on origin (git ls-remote exit 128)'
            : 'cannot look up refs/oat/projects/proj on origin (git ls-remote exit 128)',
        );
        expect(failedLookup.pulled, `${skill}: failed lookup: no pull`).toBe(
          false,
        );
      });
    }

    it('preserves existing arrival routes while completion decodes the validated archive mode', async () => {
      // The mode read remains before arrival. Terminal completion also reads
      // its validated archive mode; other modes retain their arrival route.
      const expected: Record<Skill, string> = {
        'review-provide':
          'oat project pull "$PROJECT_PATH" || { echo "oat: project pull failed for $PROJECT_PATH; resolve the reported state before continuing" >&2; exit 1; }',
        complete:
          'SYNCED_ARCHIVE_ENTRY=$(node "$SYNCED_ARCHIVE_EXECUTE_SCRIPT" \\',
        autonomous:
          'oat project pull "$PROJECT_PATH" || { echo "oat: project pull failed for $PROJECT_PATH; resolve the reported state before autonomous work continues" >&2; exit 1; }',
      };
      for (const skill of Object.keys(SKILLS) as Skill[]) {
        const { arrival } = await blocks(skill);
        expect(arrival, `${skill} arrival`).toContain(expected[skill]);
        if (skill === 'complete') {
          // H1: only a validated terminal archive decodes its retained mode.
          expect(arrival).toContain('WORKFLOW_MODE=project.workflowMode');
        } else {
          expect(arrival, `${skill} arrival has no mode read`).not.toContain(
            'WORKFLOW_MODE=',
          );
        }
      }
    });
  });

  it('the freestyle completion sequence pushes a synced project between complete-state and archive (m01 J-3)', async () => {
    // Archive refuses a dirty synced project, so the documented sequence
    // must name the push between the two commands that bracket it.
    const sites = [
      {
        path: '.agents/skills/oat-project-complete/references/freestyle-completion.md',
        anchor: 'For a freestyle project, `oat project complete-state',
      },
      {
        path: 'apps/oat-docs/docs/workflows/projects/closeout/closeout-skills.md',
        anchor: 'A freestyle project closes through',
      },
    ];
    for (const site of sites) {
      const content = await readRawRepoFile(site.path);
      const at = content.indexOf(site.anchor);
      expect(at, `${site.path} freestyle completion anchor`).toBeGreaterThan(0);
      const passage = content
        .slice(at, content.indexOf('\n\n', at))
        .replace(/\s+/g, ' ');
      const completeState = passage.indexOf(
        '`oat project complete-state <project-path>`',
      );
      const push = passage.indexOf('`oat project push <project-path>`');
      const archive = passage.indexOf('`oat project archive <project-path>`');
      expect(completeState, `${site.path} complete-state`).toBeGreaterThan(-1);
      expect(push, `${site.path} push after complete-state`).toBeGreaterThan(
        completeState,
      );
      expect(archive, `${site.path} archive after push`).toBeGreaterThan(push);
      expect(passage, `${site.path} push is synced-only`).toContain(
        'for a synced project, `oat project push <project-path>`',
      );
      expect(passage, `${site.path} push follows shape.md`).toContain(
        'subject to the publication agreement in `shape.md`',
      );
    }
  });

  describe('implement Step 0 reads the mode before the synced pull', () => {
    async function arrivalBlock(): Promise<string> {
      const implement = await readRepoFile(
        '.agents/skills/oat-project-implement/SKILL.md',
      );
      const step0 = implement.slice(
        implement.indexOf('### Step 0: Resolve Active Project'),
        implement.indexOf('### Route Loading Contract'),
      );
      const block = /```bash\n([\s\S]*?)```/.exec(step0)?.[1];
      expect(block, 'Step 0 arrival block').toBeDefined();
      return block as string;
    }

    const PROJECT = '.oat/projects/synced/proj';

    /** A stub `oat` that reads the mode from `state.md` and marks a pull. */
    async function writeStubOat(bin: string): Promise<void> {
      await writeFile(
        join(bin, 'oat'),
        [
          '#!/bin/bash',
          'case "$1 $2" in',
          `  "config get") echo "${PROJECT}" ;;`,
          '  "project scope") echo synced ;;',
          '  "project status") sed -n "s/^oat_workflow_mode: //p" "$4/state.md" ;;',
          '  "project pull") echo pulled > "$PULL_MARK" ;;',
          'esac',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
    }

    async function run(
      block: string,
      options: {
        checkout?: string;
        record?: boolean;
        refMode?: string;
        /** Exit code of each `git ls-remote` call, in order; the last repeats. */
        lsRemote?: number[];
        subdir?: string;
      },
    ): Promise<{ pulled: boolean; status: number; stderr: string }> {
      const root = await mkdtemp(join(tmpdir(), 'oat-implement-arrival-'));
      try {
        const bin = join(root, 'bin');
        await mkdir(bin);
        await mkdir(join(root, '.oat/projects/synced'), { recursive: true });
        if (options.checkout !== undefined) {
          await mkdir(join(root, PROJECT), { recursive: true });
          await writeFile(
            join(root, PROJECT, 'state.md'),
            `---\noat_workflow_mode: ${options.checkout}\n---\n`,
          );
        }
        if (options.record) {
          await writeFile(join(root, `${PROJECT}.json`), '{}\n');
        }
        await writeStubOat(bin);
        await writeFile(
          join(root, 'ls-codes'),
          (options.lsRemote ?? [0]).join('\n'),
        );
        await writeFile(
          join(bin, 'git'),
          [
            '#!/bin/bash',
            'case "$1" in',
            '  rev-parse) echo "$STUB_ROOT" ;;',
            '  ls-remote)',
            '    code=$(head -1 "$STUB_ROOT/ls-codes")',
            '    [ "$(wc -l < "$STUB_ROOT/ls-codes")" -gt 0 ] && sed -i.bak 1d "$STUB_ROOT/ls-codes"',
            '    [ -n "$code" ] || code=$(cat "$STUB_ROOT/ls-last")',
            '    echo "$code" > "$STUB_ROOT/ls-last"',
            '    [ "$code" = 0 ] && printf "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\trefs/oat/projects/proj\\n"',
            // Like git, an absent ref exits 2 only under --exit-code.
            '    [ "$code" = 2 ] && [ "$2" != --exit-code ] && exit 0',
            '    exit "$code" ;;',
            '  fetch) exit 0 ;;',
            '  show)',
            '    [ "$2" = aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:state.md ] || exit 128',
            '    printf -- "---\\noat_workflow_mode: %s\\n---\\n" "$STUB_REF_MODE" ;;',
            'esac',
            '',
          ].join('\n'),
          { mode: 0o755 },
        );
        const cwd = join(root, options.subdir ?? '');
        await mkdir(cwd, { recursive: true });
        const mark = join(root, 'pulled');
        let status = 0;
        let stderr = '';
        try {
          const result = await execFileAsync('/bin/bash', ['-c', block], {
            cwd,
            env: {
              ...process.env,
              PATH: `${bin}:${process.env.PATH}`,
              PULL_MARK: mark,
              STUB_ROOT: root,
              STUB_REF_MODE: options.refMode ?? 'quick',
            },
          });
          stderr = result.stderr;
        } catch (error) {
          const failure = error as { code?: number; stderr?: string };
          status = failure.code ?? 1;
          stderr = String(failure.stderr ?? error);
        }
        return { pulled: existsSync(mark), status, stderr };
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }

    it('stops a freestyle project before the pull and keeps the pull for other modes', async () => {
      const block = await arrivalBlock();
      expect(
        block.indexOf('if [ "$WORKFLOW_MODE" = "freestyle" ]; then'),
        'the freestyle check precedes the pull',
      ).toBeLessThan(block.indexOf('oat project pull "$PROJECT_PATH"'));

      const here = await run(block, { checkout: 'freestyle' });
      expect(here.pulled, 'freestyle checkout here: no pull').toBe(false);
      expect(here.stderr).toContain(
        'is a freestyle project; stopping before arrival',
      );
      const absent = await run(block, { refMode: 'freestyle' });
      expect(absent.pulled, 'freestyle read from the ref: no pull').toBe(false);
      expect(absent.stderr).toContain(
        'is a freestyle project; stopping before arrival',
      );
      const quickAbsent = await run(block, { refMode: 'quick' });
      expect(quickAbsent.pulled, 'quick, checkout absent: arrival pull').toBe(
        true,
      );
      const quickHere = await run(block, { checkout: 'quick' });
      expect(quickHere.pulled, 'quick, checkout here: arrival pull').toBe(true);
    });

    it('stops before the pull when the first ref lookup fails, and continues when the ref is absent (m01 R3-2)', async () => {
      const block = await arrivalBlock();
      // Only the first `git ls-remote` fails; a retry would succeed and pull.
      const failedLookup = await run(block, {
        record: true,
        lsRemote: [128, 0],
      });
      expect(failedLookup.status).toBe(1);
      expect(failedLookup.stderr).toContain(
        'cannot look up refs/oat/projects/proj on origin (git ls-remote exit 128)',
      );
      expect(failedLookup.pulled, 'failed lookup: no pull').toBe(false);
      // Exit 2 is an absent ref: arrival continues as before and the recorded
      // project still pulls.
      const absentRef = await run(block, { record: true, lsRemote: [2] });
      expect(absentRef.status).toBe(0);
      expect(absentRef.pulled, 'absent ref with a record: arrival pull').toBe(
        true,
      );
      // A ref whose mode cannot be read stops before the pull.
      const unreadable = await run(block, { record: true, refMode: '' });
      expect(unreadable.status).toBe(1);
      expect(unreadable.stderr).toContain('cannot read the mode of proj');
      expect(unreadable.pulled).toBe(false);
    });

    it('resolves the repo-relative project from the repository root when run in a subdirectory (m01 R3-4)', async () => {
      const block = await arrivalBlock();
      // The checkout says freestyle; the ref says quick. Reading from `src`
      // without resolving the root would miss the checkout and pull.
      const fromSubdir = await run(block, {
        checkout: 'freestyle',
        record: true,
        refMode: 'quick',
        subdir: 'src',
      });
      expect(fromSubdir.pulled, 'subdirectory: no pull').toBe(false);
      expect(fromSubdir.stderr).toContain(
        'is a freestyle project; stopping before arrival',
      );
    });

    it('leaves a local ref unchanged under a refs/oat/projects/* fetch refspec (m01 R3-3)', async () => {
      const block = await arrivalBlock();
      const root = await mkdtemp(join(tmpdir(), 'oat-implement-refmap-'));
      try {
        const git = (cwd: string, ...args: string[]) =>
          execFileAsync('git', args, { cwd }).then((r) => r.stdout.trim());
        const remote = join(root, 'remote.git');
        const repo = join(root, 'repo');
        const seed = join(root, 'seed');
        await git(root, 'init', '--bare', '-q', remote);
        await mkdir(seed);
        await git(seed, 'init', '-q');
        await git(seed, 'config', 'user.email', 'test@example.com');
        await git(seed, 'config', 'user.name', 'Test');
        await writeFile(
          join(seed, 'state.md'),
          '---\noat_workflow_mode: quick\n---\n',
        );
        await git(seed, 'add', 'state.md');
        await git(seed, 'commit', '-q', '-m', 'published');
        const published = await git(seed, 'rev-parse', 'HEAD');
        await git(seed, 'push', '-q', remote, `HEAD:refs/oat/projects/proj`);
        await git(seed, 'commit', '-q', '--allow-empty', '-m', 'unpublished');
        const ahead = await git(seed, 'rev-parse', 'HEAD');

        await git(root, 'clone', '-q', remote, repo);
        await git(
          repo,
          'config',
          '--add',
          'remote.origin.fetch',
          '+refs/oat/projects/*:refs/oat/projects/*',
        );
        await git(repo, 'fetch', '-q', seed, `${ahead}`);
        await git(repo, 'update-ref', 'refs/oat/projects/proj', ahead);
        const bin = join(root, 'bin');
        await mkdir(bin);
        await writeStubOat(bin);

        await execFileAsync('/bin/bash', ['-c', block], {
          cwd: repo,
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            PULL_MARK: join(root, 'pulled'),
          },
        });

        expect(published).not.toBe(ahead);
        expect(await git(repo, 'rev-parse', 'refs/oat/projects/proj')).toBe(
          ahead,
        );
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  });

  it('makes reviewer and implementer contracts name freestyle', async () => {
    const [reviewer, implementer] = await Promise.all([
      readRepoFile('.agents/agents/oat-reviewer.md'),
      readRepoFile('.agents/agents/oat-phase-implementer.md'),
    ]);

    expect(reviewer).toMatch(
      /\*\*workflow_mode\*\*: [^\n]*`goal` \| `freestyle`/,
    );
    expect(reviewer).toMatch(
      /- \*\*freestyle\*\*: no lifecycle artifact is expected\./,
    );
    expect(implementer).toMatch(
      /\(`freestyle` is never dispatched here: `oat-project-implement` stops for a\s+freestyle project/,
    );
  });
});

describe('recon canonical contracts', () => {
  it('keeps the recon skill and worker provider-neutral and versioned', async () => {
    const [skill, worker] = await Promise.all([
      readRepoFile('.agents/skills/recon/SKILL.md'),
      readRepoFile('.agents/agents/recon-worker.md'),
    ]);

    expect(skill).toMatch(/^name:\s*recon$/m);
    expect(readDeclaredVersion(skill)).toBe('1.1.8');
    expect(skill).toMatch(/provider-neutral/i);
    expect(skill).toMatch(/select each wave independently/i);
    expect(skill).toMatch(/schemaVersion: 2/i);
    expect(skill).toMatch(
      /taskClass[\s\S]{0,120}classFloor[\s\S]{0,160}selectionReason/i,
    );
    expect(skill).toMatch(/before\s+(?:any\s+)?(?:worker\s+)?launch/i);
    expect(skill).not.toMatch(/same\s+approved model and effort/i);
    expect(skill).toMatch(/one deterministic controller reconciliation/i);
    expect(skill).toMatch(/controller:reconcile-ledger-v1/i);
    expect(skill).toMatch(/No reconciliation worker is dispatched/i);
    expect(skill).toMatch(/quick[\s\S]{0,1000}no independent semantic pass/i);
    expect(skill).toMatch(/packet directory/i);
    expect(worker).toMatch(/never interact with the user/i);
    expect(worker).toMatch(/never dispatch/i);
  });
});

describe('bundled skill contract truthfulness — doctor inventory', () => {
  it('carries no hand-maintained pack manifest; the pack list comes from oat tools list', async () => {
    const doctor = await readRepoFile('.agents/skills/oat-doctor/SKILL.md');
    // The 1.x skill listed every pack's skills by name and drifted from the
    // manifest; 2.x derives packs from the `pack` field of `oat tools list`.
    expect(doctor).not.toMatch(/^`[a-z-]+` pack skills:$/m);
    expect(doctor).not.toContain('Bundled skill manifest (source of truth)');
    for (const pack of PACK_MANIFEST) {
      const names = [...getPackMemberNames(pack.name, 'skill')];
      const listed = names.filter((name) =>
        new RegExp(`^[-|]\\s*\`?${name}\`?\\s*[,|]?\\s*$`, 'm').test(doctor),
      );
      expect(listed, `${pack.name} skill names listed in the doctor`).toEqual(
        [],
      );
    }
    expect(doctor).toMatch(/`oat tools list --json --scope all`/);
    expect(doctor).toMatch(
      /grouped by `pack`|group(?:ed)? the tools by `pack`/,
    );
  });

  it('keeps the summary example free of manifest-derived denominators', async () => {
    const doctor = await readRepoFile('.agents/skills/oat-doctor/SKILL.md');
    const installedTable = doctor.slice(
      doctor.indexOf('## Installed Packs'),
      doctor.indexOf('## Outdated Skills'),
    );
    expect(installedTable.length, 'installed packs example').toBeGreaterThan(0);
    // A `2/2`-style denominator restates the manifest and drifts with it.
    expect(installedTable).not.toMatch(/\|\s*\d+\/\d+\s*\|/);
  });
});

describe('bundled skill contract truthfulness — brainstorm diagnostics', () => {
  it('keeps the brainstorm node-missing note free of a later-doctor promise', async () => {
    const brainstorm = await readRepoFile(
      '.agents/skills/oat-brainstorm/SKILL.md',
    );
    const nodeMissing = brainstorm
      .split('\n')
      .find((line) => line.startsWith('- If `node` is **missing**:'));

    expect(nodeMissing, 'node-missing branch').toBeDefined();

    // The invariant is bounded, not keyword-blocked: exactly one sentence in
    // this branch may refer to a later diagnostic reader, and it must be the
    // sentence that denies the note survives at all. Any *additional*
    // sentence promising a later run observes it therefore fails, even when
    // the truthful wording is still present alongside it.
    const readerSentences = (branch: string): string[] =>
      branch
        .split(/(?<=\.)\s+/)
        .filter((sentence) =>
          /\b(?:oat-)?doctor\b|\bdiagnostics?\b|\b(?:later|subsequent|future|another)\b[^.]*\brun\b/i.test(
            sentence,
          ),
        );
    const permitted = [
      'Nothing persists that note, so no later diagnostic run can report it.',
    ];

    expect(readerSentences(nodeMissing ?? '')).toEqual(permitted);

    // Permanent negative controls: the guard must reject a reinstated promise
    // appended beside the truthful clause, and the original pre-fix phrasing.
    expect(
      readerSentences(
        `${nodeMissing ?? ''} A subsequent \`oat-doctor\` run surfaces it under Configuration.`,
      ),
      'paraphrased promise appended beside the truthful clause',
    ).not.toEqual(permitted);
    expect(
      readerSentences(
        '- If `node` is **missing**: skip the offer entirely. Do not print the offer message. Log a one-line note in the conversation that the visual companion is unavailable in this environment (a state `oat-doctor` can pick up later: "visual companion suppressed — node not on PATH"). Proceed with `VISUAL_COMPANION = "unavailable"`.',
      ),
      'original pre-fix phrasing',
    ).not.toEqual(permitted);

    expect(nodeMissing).toMatch(/for this session only|conversation-only/i);
    expect(nodeMissing).toMatch(/nothing persists/i);
    // The immediate, supported behaviour stays intact.
    expect(nodeMissing).toContain(
      'visual companion suppressed — node not on PATH',
    );
    expect(nodeMissing).toContain('VISUAL_COMPANION = "unavailable"');
    expect(nodeMissing).toContain('skip the offer entirely');
  });
});

describe('bundled skill contract truthfulness — idea-summarize tools', () => {
  it('declares Bash and Glob alongside its prior tools', async () => {
    const skill = await readRepoFile(
      '.agents/skills/oat-idea-summarize/SKILL.md',
    );

    const frontmatter = skill.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    expect(frontmatter, 'idea-summarize frontmatter').toBeDefined();
    const declaredTools = (
      frontmatter?.match(/^allowed-tools:\s*(.+)$/m)?.[1] ?? ''
    )
      .split(',')
      .map((tool) => tool.trim())
      .filter((tool) => tool.length > 0);

    // Declaration and usage are asserted together: the steps below invoke
    // shell commands (Bash) and the Glob tool, so both must be declared, and
    // the previously declared tools must survive.
    expect(declaredTools).toEqual(
      expect.arrayContaining([
        'Read',
        'Write',
        'Bash',
        'Glob',
        'Grep',
        'AskUserQuestion',
      ]),
    );

    const resolveStep = skill.match(
      /### Step 1: Resolve Active Idea[\s\S]*?(?=### Step 2:)/,
    )?.[0];
    expect(resolveStep, 'resolve-active-idea step').toBeDefined();
    // Normal path: a shell command reads the pointer.
    expect(resolveStep).toContain('oat config get activeIdea');
    // Missing-active-idea fallback: Glob tool plus a shell write-back.
    const fallback = resolveStep?.slice(
      resolveStep.indexOf('**If missing or invalid:**'),
    );
    expect(fallback, 'missing-active-idea fallback').toBeDefined();
    expect(fallback).toContain('Use the Glob tool');
    expect(fallback).toContain('oat config set activeIdea');
  });
});

describe('bundled skill contract truthfulness — analyze progress model', () => {
  it('keeps analyze on a single ten-step progress model', async () => {
    const analyze = await readRepoFile('.agents/skills/analyze/SKILL.md');

    // No stale nine-step denominator survives anywhere in the skill.
    expect(analyze).not.toMatch(/\[\d+\/9\]/);

    const advertised = analyze.slice(
      analyze.indexOf('## Progress Indicators (User-Facing)'),
      analyze.indexOf('## Workflow'),
    );
    const advertisedSteps = [
      ...advertised.matchAll(/^- `\[(\d+)\/(\d+)\] ([^`]+)`/gm),
    ];

    expect(advertisedSteps.map(([, index]) => index)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
    ]);
    expect([...new Set(advertisedSteps.map(([, , total]) => total))]).toEqual([
      '10',
    ]);
    expect(
      new Set(advertisedSteps.map(([, , , label]) => label)).size,
      'distinct advertised step labels',
    ).toBe(10);

    // The workflow body emits the same ten-step model it advertises: same
    // indices, same denominators, same labels, one heading each.
    // Bounded at the next top-level heading so Examples, Troubleshooting, and
    // Success Criteria may legitimately quote a progress marker.
    const workflowStart = analyze.indexOf('## Workflow');
    const headingOffset = analyze.slice(workflowStart + 1).search(/^## /m);
    expect(headingOffset, 'heading after the workflow section').toBeGreaterThan(
      -1,
    );
    const workflow = analyze.slice(
      workflowStart,
      workflowStart + 1 + headingOffset,
    );
    const emitted = [...workflow.matchAll(/\[(\d+)\/(\d+)\] ([^`\n]+)/g)];
    expect(emitted.map(([, index]) => index)).toEqual(
      advertisedSteps.map(([, index]) => index),
    );
    expect(emitted.map(([, , total]) => total)).toEqual(
      advertisedSteps.map(([, , total]) => total),
    );
    expect(emitted.map(([, , , label]) => label.trim())).toEqual(
      advertisedSteps.map(([, , , label]) => label.trim()),
    );
    expect(
      [...workflow.matchAll(/^### Step (\d+):/gm)].map(([, index]) => index),
    ).toEqual(advertisedSteps.map(([, index]) => index));
  });
});

/**
 * Executable backstops for standing contract claims.
 *
 * Maintenance rule (the guidance guarded here demands one beside the claim):
 * every assertion below is keyed to a stable semantic anchor — a bolded
 * requirement-block label, a markdown heading, or a list ordinal — and, where
 * prose is guarded, a semantic phrase inside the extracted slice, never to a
 * physical line number.
 * Rewording a clause means updating its `requires` pattern in the same PR;
 * deliberately dropping a clause means deleting its row here and saying why.
 */
interface BackstopClause {
  id: string;
  requires: RegExp;
}

/**
 * Markdown a reader actually receives as guidance. HTML comments render to
 * nothing, and fenced or indented code blocks are literal samples rather than
 * directives, so counting any of them would let a requirement be disabled
 * while its words still match.
 */
function liveMarkdown(content: string): string {
  const kept: string[] = [];
  let fence: string | null = null;
  let indented = false;

  for (const line of content.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const trimmed = line.trim();
    const marker = /^(`{3,}|~{3,})/.exec(trimmed);

    if (fence !== null) {
      // CommonMark: a closer is the same fence character, at least as long.
      if (
        marker !== null &&
        marker[1]![0] === fence[0] &&
        marker[1]!.length >= fence.length
      )
        fence = null;
      continue;
    }

    if (indented) {
      // An indented block runs until a non-blank line indented under four
      // spaces; blank lines inside it belong to the block.
      if (trimmed === '' || /^ {4,}/.test(line)) continue;
      indented = false;
    }

    if (marker !== null) {
      fence = marker[1]!;
      continue;
    }

    // CommonMark indented code: four spaces after a blank line. Continuation
    // lines of a list item are indented too, but they follow a non-blank line,
    // so they stay live.
    const previous = kept.at(-1);
    if (
      /^ {4,}\S/.test(line) &&
      (previous === undefined || previous.trim() === '')
    ) {
      indented = true;
      continue;
    }

    kept.push(line);
  }

  return kept.join('\n');
}

/** Repository-relative paths the guarded prose cites as live code. */
function citedRepoPaths(text: string): string[] {
  return [...text.matchAll(/`(packages\/[^`\s]+)`/g)].map(([, path]) => path!);
}

function unresolvedRepoPaths(paths: string[]): string[] {
  const repoRoot = join(process.cwd(), '..', '..');
  return paths.filter((path) => !existsSync(join(repoRoot, path)));
}

/**
 * Additive weakening is invisible to presence-only clause matching, so the
 * guarded block carries an explicit deny list. Neither intentional carve-out
 * (a point-in-time observation needing no permanent backstop, and unguarded
 * non-normative prose) is worded with any of these terms; introducing one
 * deliberately means updating this list in the same PR.
 */
/** Top-level and nested bullet counts, so an added clause is visible. */
function bulletShape(block: string): [number, number] {
  const lines = block.split('\n');
  return [
    lines.filter((line) => /^- /.test(line)).length,
    lines.filter((line) => /^ {2}- /.test(line)).length,
  ];
}

function weakeningTerms(text: string): string[] {
  return [
    ...text.matchAll(
      /\b(?:exempt(?:s|ed|ion|ions)?|waive[ds]?|waivers?|opt(?:ed)?[ -]?out|grandfathered|optional|discretion)\b/gi,
    ),
  ].map(([term]) => term.toLowerCase());
}

/**
 * Bounded extraction of one bolded requirement block. The block runs from its
 * `**Label ...:**` opener to the next bolded opener of any case or the next
 * markdown heading, so edits above or below it neither widen nor truncate the
 * guard.
 */
function extractBoldedRequirementBlock(content: string, label: string): string {
  const live = liveMarkdown(content);
  const start = live.indexOf(`**${label}`);
  if (start === -1) return '';
  const rest = live.slice(start);
  const end = rest.slice(1).search(/\n(?:\*\*\S|#{1,6} )/);
  return (end === -1 ? rest : rest.slice(0, end + 1)).trim();
}

function normalizeProse(block: string): string {
  return block.replace(/\s+/g, ' ').trim();
}

function missingClauses(text: string, clauses: BackstopClause[]): string[] {
  return clauses
    .filter(({ requires }) => !requires.test(text))
    .map(({ id }) => id);
}

/**
 * Stable identity is two-sided. Requiring the prohibition alone would still
 * pass if an author *added* line-number keying beside it, so every sentence
 * that mentions line numbers must also deny them.
 */
function lineIdentityViolations(text: string): string[] {
  const violations: string[] = [];
  const mentions = text
    .split(/(?<=[.;])\s+/)
    .filter((sentence) => /line numbers?/i.test(sentence));
  if (mentions.length === 0) violations.push('line-identity-unmentioned');
  if (mentions.some((sentence) => !/\bnever\b|\bnot\b/i.test(sentence)))
    violations.push('line-identity-not-prohibited');
  return violations;
}

const authoringBackstopClauses: BackstopClause[] = [
  { id: 'point-in-time-class', requires: /\*\*point-in-time observation\*\*/i },
  {
    id: 'repository-static-class',
    requires: /\*\*repository-static standing invariant\*\*/i,
  },
  {
    id: 'runtime-class',
    requires: /\*\*runtime\/lifecycle standing invariant\*\*/i,
  },
  {
    id: 'point-in-time-needs-no-backstop',
    requires:
      /revalidation trigger[^.]{0,80}no permanent\s+backstop is required/i,
  },
  {
    id: 'static-owner-is-a-contract-test',
    requires:
      /decidable from tracked files[^.]{0,160}\. Back it with a contract test\./i,
  },
  {
    id: 'runtime-owner-is-the-owning-code',
    requires:
      /Enforce it in the CLI or runtime code that owns the operation, and expose a structured result/i,
  },
  {
    id: 'stable-identity',
    requires: /Never key a guard to a physical line number/i,
  },
  {
    id: 'prose-is-not-runtime-enforcement',
    requires:
      /A prose assertion is not enforcement for a runtime claim: keep the enforcement in the owning code/i,
  },
  {
    id: 'prose-pins-stay-legitimate',
    requires:
      /Pinning the prose that documents the claim is still useful and is not a substitute/i,
  },
  {
    id: 'no-cli-when-a-test-suffices',
    requires:
      /not add a CLI command when a repository-static contract test already decides the claim/i,
  },
  {
    id: 'same-pr-timing',
    requires: /Ship the claim and its backstop in the same PR/i,
  },
  {
    id: 'no-deferred-backstop',
    requires:
      /(?:Splitting them|deferring the backstop to follow-up work)[^.]{0,120}is not allowed/i,
  },
  {
    id: 'maintenance-rule-in-artifact',
    requires: /maintenance rule inside the guarded artifact/i,
  },
  {
    id: 'names-its-own-guard',
    requires:
      /packages\/cli\/src\/validation\/skills\.test\.ts`[^.]*in the same\s+PR/i,
  },
  {
    id: 'non-normative-prose-exempt',
    requires:
      /rationale, examples, troubleshooting notes, and deliberately non-normative guidance unguarded/i,
  },
  {
    id: 'names-the-static-inventory-precedent',
    requires: /validation\/autonomy-gate-inventory\.test\.ts/,
  },
  {
    id: 'names-the-shipped-copy-precedent',
    requires: /skills-bundled-docs-contract\.test\.ts/,
  },
  {
    id: 'names-the-runtime-precedent',
    requires: /commands\/project\/log\/rollup\.ts/,
  },
];

const designEchoClauses: BackstopClause[] = [
  { id: 'names-standing-invariants', requires: /standing invariant/i },
  { id: 'executable-owner', requires: /name its\s+executable owner/i },
  {
    id: 'verification-method',
    requires: /verification method in the same design/i,
  },
  {
    id: 'static-routing',
    requires: /decidable from tracked files to a contract test/i,
  },
  {
    id: 'runtime-routing',
    requires: /owns the operation and\s+emits a structured result/i,
  },
  {
    id: 'point-in-time-exempt',
    requires: /point-in-time observation[^.]{0,120}citation, not an owner/i,
  },
  {
    id: 'delegates-the-full-rule',
    requires:
      /taxonomy, stable-identity, and same-PR rules live in the `create-oat-skill` skill/i,
  },
  {
    id: 'names-its-own-guard',
    requires:
      /packages\/cli\/src\/validation\/skills\.test\.ts` in the same PR/i,
  },
];

describe('authoring contract — executable backstops for standing claims', () => {
  it('requires a same-PR executable backstop with a stable identity', async () => {
    const skill = await readRepoFile(
      '.agents/skills/create-oat-skill/SKILL.md',
    );
    const rule = extractBoldedRequirementBlock(
      skill,
      'Executable backstops for contract claims',
    );

    expect(rule, 'executable-backstops requirement block').not.toBe('');

    // The rule lives with the other OAT authoring conventions, beside the
    // autonomy inventory guidance it generalizes.
    const conventions = skill.slice(
      skill.indexOf('### Step 3: Apply OAT Conventions'),
      skill.indexOf('### Step 4: Create Files'),
    );
    expect(conventions, 'rule placement inside Step 3').toContain(rule);
    expect(
      skill.indexOf('**Autonomy gate inventory'),
      'rule follows the autonomy inventory guidance it generalizes',
    ).toBeLessThan(skill.indexOf('**Executable backstops'));

    const text = normalizeProse(rule);
    expect(missingClauses(text, authoringBackstopClauses)).toEqual([]);
    expect(lineIdentityViolations(text)).toEqual([]);

    // "Every cited mechanism exists" is repository-static by the rule's own
    // taxonomy, so it is keyed to the files rather than to the strings. A
    // rename would otherwise leave the guidance pointing at a dead precedent
    // with a green suite — the drift the plan's STOP condition is written
    // against.
    const cited = citedRepoPaths(text);
    expect(cited.length, 'repository paths cited by the rule').toBe(4);
    expect(unresolvedRepoPaths(cited), 'every cited path resolves').toEqual([]);
    expect(
      unresolvedRepoPaths([
        ...cited,
        'packages/cli/src/validation/renamed-away.test.ts',
      ]),
      'a renamed-away precedent is detected',
    ).toEqual(['packages/cli/src/validation/renamed-away.test.ts']);

    // Presence-only clause matching cannot see an obligation that is
    // neutralized by addition rather than deletion, so the block also carries
    // a weakening deny list and a bullet-structure check.
    expect(weakeningTerms(text), 'weakening vocabulary in the rule').toEqual(
      [],
    );
    expect(bulletShape(rule), 'rule bullet structure').toEqual([7, 3]);

    // Negative control: a blanket exemption appended to the block leaves every
    // required clause matched, and both additive signals still catch it.
    const exemptionAppended = `${rule}\n- Skills under active development are exempt from every requirement in this block until they stabilize.`;
    expect(
      missingClauses(
        normalizeProse(exemptionAppended),
        authoringBackstopClauses,
      ),
      'presence-only matching is blind to the appended exemption',
    ).toEqual([]);
    expect(
      weakeningTerms(normalizeProse(exemptionAppended)),
      'the deny list catches the appended exemption',
    ).toEqual(['exempt']);
    expect(
      bulletShape(exemptionAppended),
      'the bullet structure catches the appended exemption',
    ).toEqual([8, 3]);

    // Red/green mutation 1: the same-PR obligation is removed. A guard that
    // only checked for the words "backstop" or "contract test" would still
    // pass here, so this proves the timing clause is really enforced.
    const withoutSamePr = text.replace(
      /- Ship the claim and its backstop in the same PR\..*?point-in-time observation\. /,
      '',
    );
    expect(withoutSamePr, 'same-PR mutation applied').not.toBe(text);
    expect(missingClauses(withoutSamePr, authoringBackstopClauses)).toEqual([
      'same-pr-timing',
      'no-deferred-backstop',
    ]);

    // Red/green mutation 2: stable identity is rewritten to key guards to
    // physical line numbers. Both the prohibition and the two-sided sentence
    // check must fail.
    const keyedByLineNumber = text.replace(
      /Never key a guard to a physical line number;/i,
      'Key each guard to a physical line number;',
    );
    expect(keyedByLineNumber, 'line-number mutation applied').not.toBe(text);
    expect(missingClauses(keyedByLineNumber, authoringBackstopClauses)).toEqual(
      ['stable-identity'],
    );
    expect(lineIdentityViolations(keyedByLineNumber)).toEqual([
      'line-identity-not-prohibited',
    ]);

    // Red/green mutation 3: the prohibition is deleted outright rather than
    // inverted, so no line-number sentence survives at all.
    const withoutIdentityRule = text
      .split(/(?<=[.;])\s+/)
      .filter((sentence) => !/line numbers?/i.test(sentence))
      .join(' ');
    expect(withoutIdentityRule, 'identity-deletion mutation applied').not.toBe(
      text,
    );
    expect(lineIdentityViolations(withoutIdentityRule)).toEqual([
      'line-identity-unmentioned',
    ]);

    // Extraction control 1: a bolded sibling still bounds the block when its
    // label is lowercase, so requirements that move below it are not silently
    // absorbed into this rule and counted as satisfying it.
    const lowercaseSibling = skill.replace(
      '**Subagent/worker availability',
      '**subagent/worker availability',
    );
    expect(lowercaseSibling, 'lowercase-sibling control applied').not.toBe(
      skill,
    );
    expect(
      extractBoldedRequirementBlock(
        lowercaseSibling,
        'Executable backstops for contract claims',
      ),
      'a lowercase bolded sibling still bounds the block',
    ).toBe(rule);

    // Extraction control 2: commented-out prose renders to nothing, so the
    // guard must read the rule as absent rather than as live guidance.
    const commentedOut = skill.replace(rule, `<!--\n${rule}\n-->`);
    expect(commentedOut, 'comment-out control applied').not.toBe(skill);
    expect(
      extractBoldedRequirementBlock(
        commentedOut,
        'Executable backstops for contract claims',
      ),
      'commented-out guidance is not live',
    ).toBe('');

    // Extraction control 3: fenced prose is a literal sample. Demoting the
    // rule into a code block must read as absent, not as live guidance.
    const fencedOut = skill.replace(
      rule,
      ['```markdown', rule, '```'].join('\n'),
    );
    expect(fencedOut, 'fenced-out control applied').not.toBe(skill);
    expect(
      extractBoldedRequirementBlock(
        fencedOut,
        'Executable backstops for contract claims',
      ),
      'fenced guidance is a sample, not live',
    ).toBe('');

    // Extraction control 4: demoting the rule into a four-space indented block
    // after a blank line is an indented code sample, so it must read as absent
    // rather than as live guidance.
    const indentedOut = skill.replace(
      rule,
      rule
        .split('\n')
        .map((line) => `    ${line}`)
        .join('\n'),
    );
    expect(indentedOut, 'indented-demotion control applied').not.toBe(skill);
    expect(
      extractBoldedRequirementBlock(
        indentedOut,
        'Executable backstops for contract claims',
      ),
      'indented guidance is a sample, not live',
    ).toBe('');
  });

  it('echoes the obligation in design without duplicating the taxonomy', async () => {
    const design = await readRepoFile(
      '.agents/skills/oat-project-design/SKILL.md',
    );
    const echo = extractBoldedRequirementBlock(design, 'Standing invariants');

    expect(echo, 'design standing-invariant echo').not.toBe('');

    const text = normalizeProse(echo);
    expect(missingClauses(text, designEchoClauses)).toEqual([]);

    // The echo points at the authoring rule instead of restating its classes;
    // a copied taxonomy would drift out of step with create-oat-skill.
    expect(text, 'design echo must not restate the claim taxonomy').not.toMatch(
      /\*\*(?:repository-static|runtime\/lifecycle) standing invariant\*\*/i,
    );

    // Red/green mutation: dropping the executable-owner obligation leaves
    // prose that still mentions standing invariants but demands nothing.
    const withoutOwner = text.replace(
      'name its executable owner and its verification method in the same design: ',
      '',
    );
    expect(withoutOwner, 'executable-owner mutation applied').not.toBe(text);
    expect(missingClauses(withoutOwner, designEchoClauses)).toEqual([
      'executable-owner',
      'verification-method',
    ]);

    // Red/green mutation: dropping the deferral pointer would strand the
    // design echo with no owner for the taxonomy, stable-identity, and same-PR
    // rules it deliberately does not restate.
    const withoutPointer = text.replace(
      /The full taxonomy, stable-identity, and same-PR rules live in the `create-oat-skill` skill;[^.]*\./i,
      '',
    );
    expect(withoutPointer, 'delegation mutation applied').not.toBe(text);
    expect(missingClauses(withoutPointer, designEchoClauses)).toEqual([
      'delegates-the-full-rule',
    ]);

    // The echo is additive: the shared section list and the
    // requirement-to-test mapping keep their order and content.
    const iterator = design.slice(
      design.indexOf('### Step 4: Section Iterator'),
      design.indexOf('### Step 4a: Selective Review Pass'),
    );
    const sections = [...iterator.matchAll(/^(\d+)\. \*\*([^*]+)\*\*/gm)];
    expect(sections.map(([, index]) => Number(index))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(sections.at(6)?.[2]).toBe('Error Handling');
    expect(sections.at(7)?.[2]).toBe(
      'Testing Strategy (with Requirement-to-Test Mapping)',
    );
    expect(iterator).toContain('**Step a (Requirement-to-Test Mapping):**');
    expect(iterator).toContain('**Step b (Test Levels):**');
    expect(iterator).toContain('`ID | Verification | Key Scenarios`');
  });
});

describe('strict skill frontmatter YAML', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  async function validateOne(
    skillName: string,
    replace: (lines: string[]) => string[],
  ): Promise<{ skillPath: string; findings: unknown[] }> {
    const root = await mkdtemp(join(tmpdir(), 'oat-strict-yaml-'));
    tempDirs.push(root);
    const skillPath = await createSkillFile(
      root,
      skillName,
      replace(validSkillContent(skillName).split('\n')).join('\n'),
    );
    const result = await validateOatSkills(root);
    return { skillPath, findings: result.findings };
  }

  it('accepts the valid fixture with no findings', async () => {
    const { findings } = await validateOne(
      'oat-strict-valid',
      (lines) => lines,
    );
    expect(findings).toEqual([]);
  });

  it('reports a bare colon in an unquoted scalar with its file line and column', async () => {
    const { skillPath, findings } = await validateOne(
      'oat-strict-bare-colon',
      (lines) =>
        lines.map((line) =>
          line.startsWith('description:')
            ? 'description: Use when testing key: value'
            : line,
        ),
    );
    expect(findings).toContainEqual({
      file: skillPath,
      code: 'skill-frontmatter-unreadable',
      severity: 'error',
      message:
        'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 3, column 14: Nested mappings are not allowed in compact mappings',
    });
  });

  it('reports a non-string name with its location', async () => {
    const { skillPath, findings } = await validateOne(
      'oat-strict-name',
      (lines) =>
        lines.map((line) => (line.startsWith('name:') ? 'name: 123' : line)),
    );
    expect(findings).toContainEqual({
      file: skillPath,
      code: 'skill-frontmatter-type',
      severity: 'error',
      message: 'Frontmatter key name must be a string (line 2, column 7)',
    });
  });

  it('reports a non-boolean user-invocable with its location', async () => {
    const { skillPath, findings } = await validateOne(
      'oat-strict-invocable',
      (lines) =>
        lines.map((line) =>
          line.startsWith('user-invocable:') ? 'user-invocable: "true"' : line,
        ),
    );
    expect(findings).toContainEqual({
      file: skillPath,
      code: 'skill-frontmatter-type',
      severity: 'error',
      message:
        'Frontmatter key user-invocable must be a boolean (line 5, column 17)',
    });
  });

  it('reports a non-object metadata with its location', async () => {
    const { skillPath, findings } = await validateOne(
      'oat-strict-metadata',
      (lines) =>
        lines
          .filter((line) => line !== '  version: 1.0.0')
          .map((line) => (line === 'metadata:' ? 'metadata: [1.0.0]' : line)),
    );
    expect(findings).toContainEqual({
      file: skillPath,
      code: 'skill-frontmatter-unreadable',
      severity: 'error',
      message:
        'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 7, column 11: metadata must be a mapping',
    });
  });
});

describe('skill version resolution across both validators', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  async function createRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'oat-version-source-'));
    tempDirs.push(root);
    return root;
  }

  function skillContent(
    skillName: string,
    versionLines: readonly string[],
    body = 'Current instructions.',
  ): string {
    return [
      '---',
      `name: ${skillName}`,
      ...versionLines,
      'description: Use when validating skill version resolution. Provides a fixture for resolver tests.',
      'disable-model-invocation: true',
      'user-invocable: true',
      'allowed-tools: Read, Write',
      '---',
      '',
      '# Demo',
      '',
      '## Progress Indicators (User-Facing)',
      '',
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      ' OAT ▸ DEMO',
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      '',
      body,
    ].join('\n');
  }

  /**
   * Assert the arguments production actually passes to `git diff`.
   *
   * Without this the fakes would answer any `diff` call, so every fixture
   * below would still pass if production narrowed the pathspec or dropped
   * `-z` — the exact defect class controls A3 and D1 exist to catch.
   */
  function expectVersionedDiffArgs(args: readonly string[]): void {
    expect(args).toContain('--name-only');
    expect(args).toContain('-z');
    expect(args).toContain('--diff-filter=ACMR');
    expect(args).toContain('.agents/skills');
    expect(args).toContain('.agents/agents/*.md');
    expect(args).toContain('.agents/docs');
  }

  function changedSkillGit(skillName: string, baseContent: string) {
    const relativePath = `.agents/skills/${skillName}/SKILL.md`;
    return {
      gitExecFile: async (_file: string, args: string[]) => {
        if (args[0] === 'diff') {
          expectVersionedDiffArgs(args);
          return { stdout: `${relativePath}\0`, stderr: '' };
        }
        if (args[0] === 'show' && args[1] === `origin/main:${relativePath}`) {
          return { stdout: baseContent, stderr: '' };
        }
        throw new Error(`Unexpected command: git ${args.join(' ')}`);
      },
    };
  }

  function agentContent(
    agentName: string,
    versionLines: readonly string[],
    body = 'Current role instructions.',
  ): string {
    return [
      '---',
      `name: ${agentName}`,
      ...versionLines,
      'description: Use when validating agent role version resolution. Provides a fixture for gate tests.',
      'tools: Read, Bash',
      'color: cyan',
      '---',
      '',
      body,
    ].join('\n');
  }

  async function createAgentFile(
    root: string,
    agentName: string,
    content: string,
  ): Promise<string> {
    const agentsDir = join(root, '.agents', 'agents');
    await mkdir(agentsDir, { recursive: true });
    const agentPath = join(agentsDir, `${agentName}.md`);
    await writeFile(agentPath, content, 'utf8');
    return agentPath;
  }

  /**
   * A `git` fake that reports an arbitrary set of changed paths and serves an
   * arbitrary base body per path, so a fixture can express "a sibling changed
   * but the owning file did not" — the state clause D exists to catch — which
   * `changedSkillGit` cannot.
   */
  function changedPathsGit(
    changedPaths: readonly string[],
    baseContents: Readonly<Record<string, string>>,
  ) {
    return {
      gitExecFile: async (_file: string, args: string[]) => {
        if (args[0] === 'diff') {
          expectVersionedDiffArgs(args);
          return { stdout: `${changedPaths.join('\0')}\0`, stderr: '' };
        }
        if (args[0] === 'show') {
          const target = (args[1] ?? '').replace('origin/main:', '');
          const body = baseContents[target];
          if (body === undefined) {
            throw new Error(`No base content for ${target}`);
          }
          return { stdout: body, stderr: '' };
        }
        throw new Error(`Unexpected command: git ${args.join(' ')}`);
      },
    };
  }

  it('stops final PR creation when only the lower stack layer bumped a skill', async () => {
    const root = await createRoot();
    await initMainRepo(root);
    const name = 'oat-stack-test';
    const mainVersion = '1.0.0';
    const lowerVersion = '1.0.1';
    for (const [branch, version] of [
      ['main', mainVersion],
      ['stack/lower', lowerVersion],
      ['stack/upper', lowerVersion],
    ] as const) {
      if (branch !== 'main') fixtureGit(root, ['switch', '-c', branch]);
      await createSkillFile(
        root,
        name,
        skillContent(
          name,
          ['metadata:', `  version: ${version}`],
          `Instructions for ${branch}.`,
        ),
      );
      fixtureGit(root, ['add', '.agents/skills']);
      fixtureGit(root, ['commit', '-qm', `Update ${branch}`]);
    }
    const remote = join(await createRoot(), 'origin.git');
    fixtureGit(root, ['init', '--bare', '-b', 'develop', remote]);
    fixtureGit(root, ['remote', 'add', 'origin', remote]);
    fixtureGit(root, ['push', 'origin', 'main', 'main:develop', 'stack/lower']);
    fixtureGit(root, ['remote', 'set-head', 'origin', '--auto']);
    const main = await runOat(root, [
      'internal',
      'validate-skill-version-bumps',
      '--base-ref',
      'origin/main',
    ]);
    expect(main.stdout).toContain('validated 1 changed canonical skill');
    expect(main.exitCode, main.stderr).toBe(0);

    const skill = await readFile(
      new URL(
        '../../../../.agents/skills/oat-project-pr-final/SKILL.md',
        import.meta.url,
      ),
      'utf8',
    );
    const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
    const blocks = [...skill.matchAll(/^```bash\n([\s\S]*?)^```/gm)].map(
      (match) => match[1]!,
    );
    const base = blocks.find((block) => block.includes('# Resolution chain:'))!;
    const check = blocks.find((block) =>
      block.includes('oat internal validate-skill-version-bumps'),
    )!;
    const create = blocks
      .find((block) => block.includes('gh pr create --base "$BASE_BRANCH"'))!
      .split('\n')
      .find((line) => line.startsWith('gh pr create'))!;
    const run = (body: string) =>
      execFileAsync(
        'bash',
        [
          '-c',
          `oat() { node "$OAT_TEST_CLI" "$@"; }
gh() { printf 'Reached create: %s\\n' "$*"; }
${body}`,
        ],
        {
          cwd: root,
          env: { ...process.env, OAT_TEST_CLI: cli },
        },
      );
    const createPr = () =>
      run(`${base.replace('{base_arg if provided}', 'stack/lower')}
${check}
${create}`);
    await expect(createPr()).rejects.toMatchObject({
      code: 1,
      stdout: '',
      stderr: expect.stringContaining(
        'must bump its version relative to refs/remotes/origin/stack/lower (still 1.0.1)',
      ),
    });

    await createSkillFile(
      root,
      name,
      skillContent(
        name,
        ['metadata:', '  version: 1.0.2'],
        'Instructions for stack/upper.',
      ),
    );
    fixtureGit(root, ['add', '.agents/skills']);
    fixtureGit(root, ['commit', '--amend', '--no-edit', '--quiet']);
    expect((await createPr()).stdout).toContain(
      'Reached create: pr create --base stack/lower',
    );

    const staleLower = fixtureGit(root, ['rev-parse', 'origin/stack/lower']);
    const other = await createRoot();
    fixtureGit(other, ['clone', '-b', 'stack/lower', remote, '.']);
    await createSkillFile(
      other,
      name,
      skillContent(
        name,
        ['metadata:', '  version: 1.0.2'],
        'Lower branch advanced.',
      ),
    );
    fixtureGit(other, ['add', '.agents/skills']);
    fixtureGit(other, [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'Advance lower branch',
    ]);
    fixtureGit(other, ['push', 'origin', 'stack/lower']);
    expect(fixtureGit(root, ['rev-parse', 'origin/stack/lower'])).toBe(
      staleLower,
    );
    await expect(createPr()).rejects.toMatchObject({
      code: 1,
      stdout: '',
      stderr: expect.stringContaining(
        'must bump its version relative to refs/remotes/origin/stack/lower (still 1.0.2)',
      ),
    });

    await expect(
      run(`unset BASE_BRANCH DEFAULT_BRANCH BASE_REF\n${check}\n${create}`),
    ).rejects.toMatchObject({
      stdout: '',
      stderr: expect.stringContaining('BASE_BRANCH is unset'),
    });
    await expect(
      run(`BASE_BRANCH=stack/lower\nunset DEFAULT_BRANCH\n${check}\n${create}`),
    ).rejects.toMatchObject({
      stdout: '',
      stderr: expect.stringContaining('DEFAULT_BRANCH is unset'),
    });
    const noOverride = await run(
      `${base.replace('{base_arg if provided}', '')}\nprintf '%s\\n' "$BASE_BRANCH"`,
    );
    expect(noOverride.stdout).toBe('develop\n');

    // The freshly fetched ref would still reject this upper layer. An
    // unavailable remote must use the local lower branch instead.
    fixtureGit(root, ['remote', 'set-url', 'origin', join(remote, 'missing')]);
    expect((await createPr()).stdout).toContain(
      'version bump checks against refs/heads/stack/lower',
    );
    fixtureGit(root, ['remote', 'remove', 'origin']);
    expect((await createPr()).stdout).toContain(
      'version bump checks against refs/heads/stack/lower',
    );
  });

  it('requires every shared-doc symlink vendor to bump through real Git diffs', async () => {
    const root = await createRoot();
    const git = (args: string[]) =>
      execFileAsync('git', args, {
        cwd: root,
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
      });
    await git(['init', '-q']);
    await git(['config', 'user.email', 'fixture@example.invalid']);
    await git(['config', 'user.name', 'Fixture']);
    const doc = '.agents/docs/vendor/shared café\tcontract.md';
    await mkdir(join(root, '.agents/docs/vendor'), { recursive: true });
    await writeFile(join(root, doc), '# Shared contract\n');
    for (const name of [
      'oat-direct',
      'oat-directory',
      'oat-chained',
      'oat-aliased',
      'oat-tests-only',
    ]) {
      await createSkillFile(
        root,
        name,
        skillContent(name, ['metadata:', '  version: 1.2.3']),
      );
      await mkdir(join(root, '.agents/skills', name, 'references'), {
        recursive: true,
      });
    }
    await symlink(
      '../../../docs/vendor/shared café\tcontract.md',
      join(root, '.agents/skills/oat-direct/references/gate-inventory.md'),
    );
    await symlink(
      '../../../docs/vendor/shared café\tcontract.md',
      join(root, '.agents/skills/oat-direct/references/duplicate.md'),
    );
    await symlink(
      '../../../docs/vendor',
      join(root, '.agents/skills/oat-directory/references/docs'),
    );
    await symlink(
      '../../oat-directory/references/docs',
      join(root, '.agents/skills/oat-chained/references/docs'),
    );
    await symlink(
      'vendor/shared café\tcontract.md',
      join(root, '.agents/docs/alias.md'),
    );
    await symlink(
      '../../../docs/alias.md',
      join(root, '.agents/skills/oat-aliased/references/docs.md'),
    );
    await mkdir(join(root, '.agents/skills/oat-tests-only/tests'));
    await symlink(
      '../../../docs/vendor/shared café\tcontract.md',
      join(root, '.agents/skills/oat-tests-only/tests/contract.md'),
    );
    // Missing, cyclic and escaping links must not hang traversal or fabricate owners.
    await symlink(
      'missing.md',
      join(root, '.agents/skills/oat-direct/references/missing.md'),
    );
    await symlink(
      '.',
      join(root, '.agents/skills/oat-direct/references/cycle'),
    );
    await symlink(
      tmpdir(),
      join(root, '.agents/skills/oat-direct/references/outside'),
    );
    await git(['add', '.']);
    await git(['-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Base']);
    const { stdout: base } = await git(['rev-parse', 'HEAD']);
    const check = () =>
      validateChangedSkillVersionBumps(root, { baseRef: base.trim() });
    await writeFile(join(root, doc), '# Changed contract\n');
    await git(['add', '.']);
    await git([
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      'Shared change',
    ]);
    const unbumped = await check();
    expect(unbumped.validatedSkillCount).toBe(4);
    expect(unbumped.findings.map((finding) => finding.file).sort()).toEqual([
      join(root, '.agents/skills/oat-aliased/SKILL.md'),
      join(root, '.agents/skills/oat-chained/SKILL.md'),
      join(root, '.agents/skills/oat-direct/SKILL.md'),
      join(root, '.agents/skills/oat-directory/SKILL.md'),
    ]);
    expect(
      unbumped.findings.every((finding) => finding.message.includes(doc)),
    ).toBe(true);
    await createSkillFile(
      root,
      'oat-direct',
      skillContent('oat-direct', ['metadata:', '  version: 1.2.4']),
    );
    await git(['add', '.']);
    await git([
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      'First bump',
    ]);
    expect(
      (await check()).findings.map((finding) => finding.file).sort(),
    ).toEqual([
      join(root, '.agents/skills/oat-aliased/SKILL.md'),
      join(root, '.agents/skills/oat-chained/SKILL.md'),
      join(root, '.agents/skills/oat-directory/SKILL.md'),
    ]);
    for (const name of ['oat-directory', 'oat-chained', 'oat-aliased']) {
      await createSkillFile(
        root,
        name,
        skillContent(name, ['metadata:', '  version: 1.2.4']),
      );
    }
    await git(['add', '.']);
    await git([
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      'Second bump',
    ]);
    expect((await check()).findings).toEqual([]);
    const { stdout: bumped } = await git(['rev-parse', 'HEAD']);
    await writeFile(
      join(root, '.agents/docs/unvendored.md'),
      '# No consumer\n',
    );
    await git(['add', '.']);
    await git([
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      'Unvendored doc',
    ]);
    expect(
      await validateChangedSkillVersionBumps(root, { baseRef: bumped.trim() }),
    ).toEqual({
      validatedSkillCount: 0,
      findings: [],
    });
  });

  it('accepts a metadata-only skill with no alias warning', async () => {
    const root = await createRoot();
    await createSkillFile(
      root,
      'oat-metadata-version',
      skillContent('oat-metadata-version', ['metadata:', '  version: 1.2.3']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([]);
  });

  it('resolves nested and quoted metadata.version through the validator path', async () => {
    const root = await createRoot();
    await createSkillFile(
      root,
      'oat-metadata-quoted',
      skillContent('oat-metadata-quoted', [
        'metadata:',
        '  author: oat',
        '  version: "1.2.3"',
      ]),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([]);
  });

  it('reports exactly once for a non-oat-* alias-only skill', async () => {
    const root = await createRoot();
    // The structural checks are `oat-*` only, so before the version-alias pass
    // iterated every skill this skill could never be reported at all.
    const aliasSkillPath = await createSkillFile(
      root,
      'create-oat-skill',
      skillContent('create-oat-skill', ['version: 1.5.2']),
    );
    await createSkillFile(
      root,
      'oat-metadata-version',
      skillContent('oat-metadata-version', ['metadata:', '  version: 1.2.3']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: aliasSkillPath,
        code: 'skill-version-alias',
        severity: 'error',
        message:
          'Frontmatter version 1.5.2 uses the deprecated top-level alias; move it to metadata.version (metadata.version wins when both are present)',
      },
    ]);
    expect(result.validatedSkillCount).toBe(1);
  });

  it('keeps the alias finding out of the bump result for a non-oat-* skill', async () => {
    const root = await createRoot();
    await createSkillFile(
      root,
      'create-oat-skill',
      skillContent('create-oat-skill', ['version: 1.5.2']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'create-oat-skill',
        skillContent('create-oat-skill', ['version: 1.5.1'], 'Base.'),
      ),
    );

    // `validate-skill-version-bumps.ts` sets exit 1 on any finding regardless
    // of severity, so an alias finding here would fail the bump gate for every
    // changed skill in the repository. The alias is an error since step 1 of
    // the retirement schedule, which makes the separation matter more.
    expect(result.findings).toEqual([]);
  });

  it('reports a version conflict as an error from the structural validator', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-version-conflict',
      skillContent('oat-version-conflict', [
        'version: 1.2.3',
        'metadata:',
        '  version: 2.0.0',
      ]),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-conflict',
        severity: 'error',
        message:
          'Frontmatter metadata.version (2.0.0) and top-level version (1.2.3) differ; a conflicting skill has no resolvable version',
      },
    ]);
  });

  it('reports a version conflict as an error from the bump validator', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-version-conflict',
      skillContent('oat-version-conflict', [
        'version: 1.2.3',
        'metadata:',
        '  version: 2.0.0',
      ]),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-version-conflict',
        skillContent('oat-version-conflict', ['version: 1.2.3'], 'Base.'),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-conflict',
        severity: 'error',
        message:
          'Frontmatter metadata.version (2.0.0) and top-level version (1.2.3) differ; a conflicting skill has no resolvable version',
      },
    ]);
  });

  it('enforces the bump on a metadata-only skill', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-bump',
      skillContent('oat-metadata-bump', ['metadata:', '  version: 1.2.3']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-metadata-bump',
        skillContent(
          'oat-metadata-bump',
          ['metadata:', '  version: 1.2.3'],
          'Base.',
        ),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3); ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('accepts a bumped metadata-only skill', async () => {
    const root = await createRoot();
    await createSkillFile(
      root,
      'oat-metadata-bump',
      skillContent('oat-metadata-bump', ['metadata:', '  version: 1.2.4']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-metadata-bump',
        skillContent(
          'oat-metadata-bump',
          ['metadata:', '  version: 1.2.3'],
          'Base.',
        ),
      ),
    );

    expect(result.findings).toEqual([]);
  });

  it('compares a migrated metadata.version against a top-level base version', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-migrated',
      skillContent('oat-metadata-migrated', ['metadata:', '  version: 1.2.2']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-metadata-migrated',
        skillContent('oat-metadata-migrated', ['version: 1.2.3'], 'Base.'),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        message:
          'Changed canonical skill or agent role version must increase relative to origin/main (base 1.2.3, current 1.2.2); ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('runs the semver check on metadata.version', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-semver',
      skillContent('oat-metadata-semver', ['metadata:', '  version: "1.2"']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      message: 'Frontmatter version must be valid semver (e.g., 1.0.0)',
    });
  });

  it('reports a metadata.version that YAML reads as a number', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-numeric',
      skillContent('oat-metadata-numeric', ['metadata:', '  version: 1.2']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-unusable',
        severity: 'error',
        message:
          'Frontmatter declares a version that cannot be read; use a quoted semver string (unquoted, version: 1.10 is the number 1.1)',
      },
    ]);
  });

  it('reports malformed frontmatter instead of skipping the version silently', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-malformed',
      skillContent('oat-metadata-malformed', ['metadata: not-a-map']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      code: 'skill-frontmatter-unreadable',
      severity: 'error',
      message:
        'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 3, column 11: metadata must be a mapping',
    });
  });

  it('reports malformed frontmatter for a non-oat-* skill too', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'create-oat-skill',
      skillContent('create-oat-skill', ['version: 1.5.2', 'metadata: broken']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-unreadable',
        severity: 'error',
        message:
          'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 4, column 11: metadata must be a mapping',
      },
    ]);
  });

  it('does not let malformed frontmatter bypass bump enforcement', async () => {
    const root = await createRoot();
    // Before the resolver was strict, a line regex still read the untouched
    // top-level version here and enforced the bump. Skipping the check on an
    // unreadable block would turn a broken `metadata:` entry into a way to
    // keep a stale version.
    const skillPath = await createSkillFile(
      root,
      'oat-bump-bypass',
      skillContent('oat-bump-bypass', ['version: 1.2.3', 'metadata: broken']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-bump-bypass',
        skillContent('oat-bump-bypass', ['version: 1.2.3'], 'Base.'),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-unreadable',
        severity: 'error',
        message:
          'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 4, column 11: metadata must be a mapping',
      },
    ]);
  });

  it('reports a declared metadata.version that resolves to nothing', async () => {
    const root = await createRoot();
    // YAML reads `1.10` as the number 1.1, so no usable version resolves; the
    // declaration still has to be reported rather than read as "unversioned".
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-unusable',
      skillContent('oat-metadata-unusable', ['metadata:', '  version: 1.10']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      code: 'skill-version-unusable',
      severity: 'error',
      message:
        'Frontmatter declares a version that cannot be read; use a quoted semver string (unquoted, version: 1.10 is the number 1.1)',
    });
  });

  it('reports an unusable declaration even when the other position resolves', async () => {
    const root = await createRoot();
    // `version: 1.10` is a version the author wrote and OAT cannot read; a
    // valid metadata.version beside it must not mask that.
    const skillPath = await createSkillFile(
      root,
      'oat-mixed-declaration',
      skillContent('oat-mixed-declaration', [
        'version: 1.10',
        'metadata:',
        '  version: 1.0.1',
      ]),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-unusable',
        severity: 'error',
        message:
          'Frontmatter declares a version that cannot be read; use a quoted semver string (unquoted, version: 1.10 is the number 1.1)',
      },
    ]);
  });

  it('reports unreadable frontmatter once when both passes run', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-bump-bypass',
      skillContent('oat-bump-bypass', ['version: 1.2.3', 'metadata: broken']),
    );

    const result = await validateOatSkills(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-bump-bypass',
        skillContent('oat-bump-bypass', ['version: 1.2.3'], 'Base.'),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-unreadable',
        severity: 'error',
        message:
          'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 4, column 11: metadata must be a mapping',
      },
    ]);
  });

  it('does not let an unusable version bypass bump enforcement', async () => {
    const root = await createRoot();
    // The base code's line regex read `1.10` as a string and enforced the
    // bump ("still 1.10"). The strict resolver reads no version at all, so
    // without this guard the changed skill would pass the gate untouched.
    const skillPath = await createSkillFile(
      root,
      'oat-unusable-bypass',
      skillContent('oat-unusable-bypass', ['version: 1.10']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-unusable-bypass',
        skillContent('oat-unusable-bypass', ['version: 1.10'], 'Base.'),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-unusable',
        severity: 'error',
        message:
          'Frontmatter declares a version that cannot be read; use a quoted semver string (unquoted, version: 1.10 is the number 1.1)',
      },
    ]);
  });

  it('reports an unusable version on a non-oat-* skill from the structural pass', async () => {
    const root = await createRoot();
    // The `oat-*` structural loop can never see this file; the version-source
    // pass iterates every skill, which is where the finding has to come from.
    const skillPath = await createSkillFile(
      root,
      'nonoat-numeric',
      skillContent('nonoat-numeric', ['version: 1.10']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-unusable',
        severity: 'error',
        message:
          'Frontmatter declares a version that cannot be read; use a quoted semver string (unquoted, version: 1.10 is the number 1.1)',
      },
    ]);
  });

  it('does not let malformed base frontmatter bypass bump enforcement', async () => {
    const root = await createRoot();
    // The base copy carries `metadata:` with no map beside a valid version;
    // the current copy is clean and keeps the same version while the body
    // changes. Resolving the base to null must not skip the comparison.
    const skillPath = await createSkillFile(
      root,
      'oat-malformed-base',
      skillContent('oat-malformed-base', ['version: 1.2.3']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-malformed-base',
        skillContent(
          'oat-malformed-base',
          ['version: 1.2.3', 'metadata:'],
          'Base.',
        ),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-unreadable',
        severity: 'error',
        message:
          'Changed canonical skill cannot be version-checked against origin/main: the base frontmatter is not a valid YAML mapping with unique keys',
      },
    ]);
  });

  it('does not let a conflicting base hide a downgrade', async () => {
    const root = await createRoot();
    // The base declares 2.0.0 at the top level and 1.0.0 under metadata.
    // Comparing against the metadata side alone would read 1.1.0 as an
    // increase and accept a downgrade from the version the base also declares.
    const skillPath = await createSkillFile(
      root,
      'oat-conflicting-base',
      skillContent('oat-conflicting-base', ['version: 1.1.0']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-conflicting-base',
        skillContent(
          'oat-conflicting-base',
          ['version: 2.0.0', 'metadata:', '  version: 1.0.0'],
          'Base.',
        ),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-conflict',
        severity: 'error',
        message:
          'Changed canonical skill cannot be version-checked against origin/main: the base frontmatter metadata.version (1.0.0) and top-level version (2.0.0) differ',
      },
    ]);
  });

  it('does not let an unusable base version bypass bump enforcement', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-unusable-base',
      skillContent('oat-unusable-base', ['version: 1.2.3']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-unusable-base',
        skillContent('oat-unusable-base', ['version: 1.10'], 'Base.'),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-unusable',
        severity: 'error',
        message:
          'Changed canonical skill cannot be version-checked against origin/main: the base frontmatter declares a version that cannot be read',
      },
    ]);
  });

  it('reports a declared top-level version that resolves to nothing', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-empty-version',
      skillContent('oat-empty-version', ['version:']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toContainEqual({
      file: skillPath,
      code: 'skill-version-unusable',
      severity: 'error',
      message:
        'Frontmatter declares a version that cannot be read; use a quoted semver string (unquoted, version: 1.10 is the number 1.1)',
    });
  });

  // ---------------------------------------------------------------------
  // Clause A: canonical agent roles are inside the bump gate's pathspec.
  // ---------------------------------------------------------------------

  it('reports a changed agent role whose version did not move', async () => {
    const root = await createRoot();
    const agentPath = await createAgentFile(
      root,
      'oat-fixture',
      agentContent('oat-fixture', ['version: 1.1.5']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/agents/oat-fixture.md'], {
        '.agents/agents/oat-fixture.md': agentContent(
          'oat-fixture',
          ['version: 1.1.5'],
          'Base role instructions.',
        ),
      }),
    );

    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([
      {
        file: agentPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.1.5); ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('accepts a changed agent role that declares a bumped top-level version', async () => {
    const root = await createRoot();
    await createAgentFile(
      root,
      'oat-fixture',
      agentContent('oat-fixture', ['version: 1.1.6']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/agents/oat-fixture.md'], {
        '.agents/agents/oat-fixture.md': agentContent(
          'oat-fixture',
          ['version: 1.1.5'],
          'Base role instructions.',
        ),
      }),
    );

    // `DR-260908-bundled-skills-declare` deliberately leaves agent roles on the
    // top-level field and reserves their migration for a separate decision, so
    // this gate must accept a top-level bump. A change that made it demand
    // `metadata.version` here would contradict an accepted decision, and this
    // case is what fails first.
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([]);
  });

  it('still reports a changed skill after the pathspec widened', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-pathspec-guard',
      skillContent('oat-pathspec-guard', ['metadata:', '  version: 1.2.3']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-pathspec-guard',
        skillContent(
          'oat-pathspec-guard',
          ['metadata:', '  version: 1.2.3'],
          'Base.',
        ),
      ),
    );

    // Widening the pathspec from `.agents/skills/*/SKILL.md` to the whole
    // directory must not drop the original half. A typo that narrowed it would
    // reproduce the exact defect class this gate exists to prevent, and this
    // case plus live control A3 are what catch it.
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([
      {
        file: skillPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3); ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  // ---------------------------------------------------------------------
  // Clause B: no frontmatter, and no resolvable version, both block.
  // ---------------------------------------------------------------------

  it('reports a changed skill with no frontmatter block', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-no-frontmatter',
      '# Demo\n\nNo frontmatter at all.\n',
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-no-frontmatter',
        skillContent('oat-no-frontmatter', ['metadata:', '  version: 1.2.3']),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-missing',
        severity: 'error',
        message:
          'Missing frontmatter block (--- ... ---); a changed canonical skill or agent role must declare a version',
      },
    ]);
  });

  it('reports a changed skill whose metadata map declares no version', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-metadata-no-version',
      skillContent('oat-metadata-no-version', ['metadata:', '  author: oat']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-metadata-no-version',
        skillContent(
          'oat-metadata-no-version',
          ['metadata:', '  version: 1.2.3'],
          'Base.',
        ),
      ),
    );

    // A `metadata:` map with no `version` child is the shape bundled skills
    // use, so this is the state that would most easily have shipped unnoticed.
    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-missing',
        severity: 'error',
        message:
          'Frontmatter declares no resolvable version; declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('reports a non-oat skill with no frontmatter block in structural validation', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'create-agnostic-fixture',
      '# Demo\n\nNo frontmatter at all.\n',
    );

    const result = await validateOatSkills(root);

    // The `oat-*` structural loop reports a missing block with its own
    // message, but it never sees a `create-*` directory; before the
    // version-source pass reported this state, neither validator did.
    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-missing',
        severity: 'error',
        message:
          'Missing frontmatter block (--- ... ---); a changed canonical skill or agent role must declare a version',
      },
    ]);
  });

  it('reports a non-oat skill whose metadata map declares no version in structural validation', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'create-agnostic-fixture',
      skillContent('create-agnostic-fixture', ['metadata:', '  author: oat']),
    );

    const result = await validateOatSkills(root);

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-missing',
        severity: 'error',
        message:
          'Frontmatter declares no resolvable version; declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('reports a missing frontmatter block exactly once for an oat-* skill', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-no-frontmatter-structural',
      '# Demo\n\nNo frontmatter at all.\n',
    );

    // `baseRef` is supplied so all three passes that can see this file run in
    // one call: the `oat-*` structural loop, the version-source pass, and the
    // bump collector. Without it the combined path is never exercised and the
    // deduplication this asserts would be untested.
    const result = await validateOatSkills(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(
        ['.agents/skills/oat-no-frontmatter-structural/SKILL.md'],
        {
          '.agents/skills/oat-no-frontmatter-structural/SKILL.md':
            '# Demo\n\nBase without frontmatter either.\n',
        },
      ),
    );

    // Exactly one finding per file: the pre-existing structural message wins,
    // so no input that already reported changes what it reports, and the
    // coded finding does not pile a second report on top of it.
    const missingBlockFindings = result.findings.filter(
      (finding) =>
        finding.file === skillPath &&
        finding.message.startsWith('Missing frontmatter block'),
    );
    expect(missingBlockFindings).toEqual([
      { file: skillPath, message: 'Missing frontmatter block (--- ... ---)' },
    ]);
  });

  it('prefers the malformed diagnosis over the missing-version diagnosis', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-malformed-masking',
      [
        '---',
        'name: oat-malformed-masking',
        'name: duplicate',
        '---',
        '',
        '# Demo',
      ].join('\n'),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-malformed-masking',
        skillContent('oat-malformed-masking', [
          'metadata:',
          '  version: 1.2.3',
        ]),
      ),
    );

    // Masking control. The frontmatter is present but unreadable, so the
    // specific `skill-frontmatter-unreadable` diagnosis must fire rather than
    // the generic missing-block or missing-version one added at the tail of
    // the guard chain.
    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-unreadable',
        severity: 'error',
        message:
          'Frontmatter must be a valid YAML mapping with unique keys (version could not be read): line 3, column 1: Map keys must be unique',
      },
    ]);
  });

  it('reports an uncomparable base separately from a current-state defect', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-uncomparable-base',
      skillContent('oat-uncomparable-base', ['metadata:', '  version: 1.2.4']),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit('oat-uncomparable-base', '# Base with no frontmatter.\n'),
    );

    // The current file is well-formed and bumped; only the base is unreadable.
    // The message must say the base cannot be compared rather than accusing
    // the file the author just changed.
    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-missing',
        severity: 'error',
        message:
          'Changed canonical skill cannot be version-checked against origin/main: the base file has no frontmatter block (--- ... ---)',
      },
    ]);
  });

  it('reports a base whose frontmatter declares no version as uncomparable', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-uncomparable-base-version',
      skillContent('oat-uncomparable-base-version', [
        'metadata:',
        '  version: 1.2.4',
      ]),
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-uncomparable-base-version',
        skillContent('oat-uncomparable-base-version', [
          'metadata:',
          '  author: oat',
        ]),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-version-missing',
        severity: 'error',
        message:
          'Changed canonical skill cannot be version-checked against origin/main: the base frontmatter declares no resolvable version',
      },
    ]);
  });

  // ---------------------------------------------------------------------
  // Clause C: the alias finding is an error, and stays out of the bump gate.
  // ---------------------------------------------------------------------

  it('keeps the bundled tree free of alias findings', async () => {
    const repoRoot = join(process.cwd(), '..', '..');

    const result = await validateOatSkills(repoRoot);

    // The schedule precondition for promoting the alias to an error: the
    // bundled tree carries none. A regression that reintroduced a top-level
    // `version:` under `.agents/skills` now fails here rather than in CI's
    // `oat:validate-skills` step.
    expect(
      result.findings.filter(
        (finding) => finding.code === 'skill-version-alias',
      ),
    ).toEqual([]);
    expect(result.findings).toEqual([]);
  });

  // ---------------------------------------------------------------------
  // Clause D: a change to any bundled file of a skill is a change to it.
  // ---------------------------------------------------------------------

  it('reports a skill whose scripts changed while SKILL.md did not', async () => {
    const root = await createRoot();
    const unchanged = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    const skillPath = await createSkillFile(root, 'oat-fixture', unchanged);

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-fixture/scripts/run.mjs'], {
        '.agents/skills/oat-fixture/SKILL.md': unchanged,
      }),
    );

    // `scripts/` ships to every `oat tools install` consumer, so identical
    // `SKILL.md` bytes are the failure here, not a reason to skip. The message
    // names the changed sibling so the failure says what actually moved.
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([
      {
        file: skillPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3) ' +
          '[changed: scripts/run.mjs]; ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
    expect(result.findings[0]?.message).toContain('scripts/run.mjs');
  });

  it('ignores a tests-only change', async () => {
    const root = await createRoot();
    const unchanged = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    await createSkillFile(root, 'oat-fixture', unchanged);

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-fixture/tests/contract.test.mjs'], {
        '.agents/skills/oat-fixture/SKILL.md': unchanged,
      }),
    );

    // `bundle-assets.sh` strips `tests/`, so it never reaches a consumer.
    // Demanding a bump for it would train maintainers to bump reflexively.
    expect(result.validatedSkillCount).toBe(0);
    expect(result.findings).toEqual([]);
  });

  it('keeps the identical-content skip for the owning file alone', async () => {
    const root = await createRoot();
    const unchanged = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    await createSkillFile(root, 'oat-fixture', unchanged);

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-fixture/SKILL.md'], {
        '.agents/skills/oat-fixture/SKILL.md': unchanged,
      }),
    );

    // The original skip exists for a rename or mode change: the owning file is
    // listed with unchanged bytes and nothing else moved. Removing the
    // `changedPaths` guard that narrows it would fail this case.
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([]);
  });

  it('groups every changed sibling under one owning file', async () => {
    const root = await createRoot();
    const unchanged = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    const skillPath = await createSkillFile(root, 'oat-fixture', unchanged);

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(
        [
          '.agents/skills/oat-fixture/references/guide.md',
          '.agents/skills/oat-fixture/scripts/run.mjs',
          '.agents/skills/oat-fixture/tests/contract.test.mjs',
        ],
        { '.agents/skills/oat-fixture/SKILL.md': unchanged },
      ),
    );

    // One skill that must bump once, not three findings; `tests/` drops out.
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([
      {
        file: skillPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3) ' +
          '[changed: references/guide.md, scripts/run.mjs]; ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('still validates a nested SKILL.md as its own versioned file', async () => {
    const root = await createRoot();
    const owner = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    const ownerPath = await createSkillFile(root, 'oat-fixture', owner);

    const nestedDir = join(
      root,
      '.agents',
      'skills',
      'oat-fixture',
      'references',
      'example',
    );
    await mkdir(nestedDir, { recursive: true });
    const nestedPath = join(nestedDir, 'SKILL.md');
    const nested = skillContent('oat-nested', [
      'metadata:',
      '  version: 2.0.0',
    ]);
    await writeFile(nestedPath, nested, 'utf8');

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(
        ['.agents/skills/oat-fixture/references/example/SKILL.md'],
        {
          '.agents/skills/oat-fixture/SKILL.md': owner,
          '.agents/skills/oat-fixture/references/example/SKILL.md':
            skillContent(
              'oat-nested',
              ['metadata:', '  version: 2.0.0'],
              'Base.',
            ),
        },
      ),
    );

    // A Git pathspec `*` crosses `/`, so the pre-existing
    // `.agents/skills/<star>/SKILL.md` pathspec already matched this nested
    // file and checked its own version. Mapping it only to the outer skill
    // would drop a finding the gate already emitted. It maps to both: the
    // nested file must bump, and so must the skill that ships it.
    expect(result.validatedSkillCount).toBe(2);
    expect(result.findings).toEqual([
      {
        file: ownerPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3) ' +
          '[changed: references/example/SKILL.md]; ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
      {
        file: nestedPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 2.0.0); ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('maps a changed sibling whose name is not ASCII', async () => {
    const root = await createRoot();
    const unchanged = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    const skillPath = await createSkillFile(root, 'oat-fixture', unchanged);

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-fixture/scripts/café.mjs'], {
        '.agents/skills/oat-fixture/SKILL.md': unchanged,
      }),
    );

    // Reachable only because the diff is read with `-z`. Without it Git
    // C-quotes this path to `".agents/skills/oat-fixture/scripts/caf\303\251.mjs"`,
    // which fails the `.agents/skills/` prefix test and would let shipped
    // content change under an unchanged version.
    expect(result.validatedSkillCount).toBe(1);
    expect(result.findings).toEqual([
      {
        file: skillPath,
        message:
          'Changed canonical skill or agent role must bump its version relative to origin/main (still 1.2.3) ' +
          '[changed: scripts/café.mjs]; ' +
          'declare metadata.version (a canonical agent role under .agents/agents may declare a top-level version: instead)',
      },
    ]);
  });

  it('reports an empty frontmatter block exactly once', async () => {
    const root = await createRoot();
    // `getFrontmatterBlock` returns "" here, not null: the `---` pair exists
    // but declares nothing. The `oat-*` structural loop has always treated
    // that as a missing block, so the version-source pass and the bump
    // collector must agree rather than adding a second, different diagnosis.
    const empty = '---\n\n---\n\n# Demo\n';
    const skillPath = await createSkillFile(root, 'oat-empty-block', empty);

    const result = await validateOatSkills(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-empty-block/SKILL.md'], {
        '.agents/skills/oat-empty-block/SKILL.md': '---\n\n---\n\n# Base\n',
      }),
    );

    expect(
      result.findings.filter((finding) => finding.file === skillPath),
    ).toEqual([
      { file: skillPath, message: 'Missing frontmatter block (--- ... ---)' },
    ]);
  });

  it('reports a changed skill whose frontmatter block is empty', async () => {
    const root = await createRoot();
    const skillPath = await createSkillFile(
      root,
      'oat-empty-block-bump',
      '---\n\n---\n\n# Demo\n',
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedSkillGit(
        'oat-empty-block-bump',
        skillContent('oat-empty-block-bump', ['metadata:', '  version: 1.2.3']),
      ),
    );

    expect(result.findings).toEqual([
      {
        file: skillPath,
        code: 'skill-frontmatter-missing',
        severity: 'error',
        message:
          'Missing frontmatter block (--- ... ---); a changed canonical skill or agent role must declare a version',
      },
    ]);
  });

  it('excludes a nested SKILL.md under tests from the gate', async () => {
    const root = await createRoot();
    const unchanged = skillContent('oat-fixture', [
      'metadata:',
      '  version: 1.2.3',
    ]);
    await createSkillFile(root, 'oat-fixture', unchanged);

    const nestedDir = join(
      root,
      '.agents',
      'skills',
      'oat-fixture',
      'tests',
      'fixture',
    );
    await mkdir(nestedDir, { recursive: true });
    await writeFile(
      join(nestedDir, 'SKILL.md'),
      skillContent('oat-tests-fixture', ['metadata:', '  version: 1.0.0']),
      'utf8',
    );

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-fixture/tests/fixture/SKILL.md'], {
        '.agents/skills/oat-fixture/SKILL.md': unchanged,
      }),
    );

    // The old wildcard pathspec matched this path too, so excluding it narrows
    // that pathspec by one shape. That is the deliberate trade recorded in
    // `resolveOwningVersionedFiles`: a `SKILL.md` under `tests/` is test data,
    // it never reaches a consumer, and demanding a bump for it is exactly the
    // reflexive bumping the `tests/` boundary exists to prevent. Neither the
    // fixture nor the skill that contains it is asked to bump.
    expect(result.validatedSkillCount).toBe(0);
    expect(result.findings).toEqual([]);
  });

  it('drops a changed sibling whose skill no longer has a SKILL.md', async () => {
    const root = await createRoot();

    const result = await validateChangedSkillVersionBumps(
      root,
      { baseRef: 'origin/main' },
      changedPathsGit(['.agents/skills/oat-removed/scripts/run.mjs'], {}),
    );

    // The skill was removed or renamed away, so there is nothing left to bump
    // and nothing to read from disk.
    expect(result.validatedSkillCount).toBe(0);
    expect(result.findings).toEqual([]);
  });
});
