import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import { createLoggerCapture } from '@commands/__tests__/helpers';
import { buildDocumentationConfig } from '@commands/docs/init/scaffold';
import { createDocsNavSyncCommand } from '@commands/docs/nav/sync';
import type { OatConfig } from '@config/oat-config';
import { dirExists } from '@fs/io';
import type { Scope } from '@shared/types';
import { Command } from 'commander';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GenerateIndexOptions, IndexEntry } from './generator';
import {
  createDocsGenerateIndexCommand,
  GENERATED_INDEX_WARNING,
} from './index';

const REPO_ROOT = '/tmp/repo';

/** Mirrors the command's production `readLinkIfSymlink` default. */
async function readLinkIfSymlink(path: string): Promise<string | null> {
  try {
    return await readlink(path);
  } catch {
    return null;
  }
}

/**
 * The real Fumadocs scaffold seed (`buildDocumentationConfig`), rebased onto the
 * repo-relative app root used by these tests. Deriving it from the scaffold
 * function keeps the fixture from encoding a config shape `oat docs init` never
 * writes.
 */
function fumadocsScaffoldConfig(appDir = 'apps/docs'): OatConfig {
  return {
    version: 1,
    documentation: buildDocumentationConfig('fumadocs', appDir),
  };
}

function mkdocsScaffoldConfig(appDir = 'apps/docs'): OatConfig {
  return {
    version: 1,
    documentation: buildDocumentationConfig('mkdocs', appDir),
  };
}

interface HarnessOptions {
  cwd?: string;
  repoRoot?: string;
  config?: OatConfig;
  /** Absolute directories that exist on the simulated filesystem. */
  directories?: string[];
  /** Absolute path → contents for files that exist before the run. */
  files?: Record<string, string>;
  /** Replaces the default no-symlink `realpath` stub. */
  realpath?: (path: string) => Promise<string>;
  /** Entries the mocked generator returns. Defaults to a single page. */
  entries?: IndexEntry[];
}

function createHarness(options: HarnessOptions = {}) {
  const capture = createLoggerCapture();
  const cwd = options.cwd ?? REPO_ROOT;
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const config: OatConfig = options.config ?? {
    version: 1,
    documentation: { root: 'apps/docs', tooling: 'fumadocs' },
  };
  const directories = new Set(
    options.directories ?? [
      `${REPO_ROOT}/apps/docs`,
      `${REPO_ROOT}/apps/docs/docs`,
    ],
  );
  const files = new Map(Object.entries(options.files ?? {}));

  const writtenConfigs: Array<{ repoRoot: string; config: OatConfig }> = [];
  const writtenFiles: Array<{ path: string; content: string }> = [];
  const indexedDirs: string[] = [];
  const requestedExcludes: string[][] = [];

  const entries: IndexEntry[] = options.entries ?? [
    { title: 'Home', path: 'index.md', description: 'Welcome' },
  ];

  const readOatConfigMock = vi.fn(async () => structuredClone(config));
  const generateIndexMock = vi.fn(
    async (docsDir: string, generateOptions: GenerateIndexOptions) => {
      indexedDirs.push(docsDir);
      requestedExcludes.push(generateOptions.excludes ?? []);
      return structuredClone(entries);
    },
  );
  const writeOatConfigMock = vi.fn(
    async (root: string, nextConfig: OatConfig) => {
      writtenConfigs.push({ repoRoot: root, config: nextConfig });
    },
  );

  const command = createDocsGenerateIndexCommand({
    buildCommandContext: (globalOptions: GlobalOptions): CommandContext => ({
      scope: 'all' as Scope,
      dryRun: false,
      verbose: globalOptions.verbose ?? false,
      json: globalOptions.json ?? false,
      cwd: globalOptions.cwd ?? cwd,
      home: '/tmp/home',
      interactive: !(globalOptions.json ?? false),
      logger: capture.logger,
    }),
    fileDeps: {
      generateIndex: generateIndexMock,
      renderIndex: vi.fn(() => '- [Home](index.md) — Welcome\n'),
      writeFile: vi.fn(async (path: string, content: string) => {
        writtenFiles.push({ path, content });
        files.set(path, content);
      }),
      readOatConfig: readOatConfigMock,
      writeOatConfig: writeOatConfigMock,
      resolveRepoRoot: vi.fn(async () => repoRoot),
      dirExists: vi.fn(async (path: string) => directories.has(path)),
      readFileIfPresent: vi.fn(async (path: string) => files.get(path) ?? null),
      // A filesystem with no symlinks: every existing path is its own real
      // path, and anything else reports ENOENT the way `realpath` does.
      realpath: vi.fn(
        options.realpath ??
          (async (path: string) => {
            if (directories.has(path) || files.has(path)) {
              return path;
            }
            const error = new Error(
              `ENOENT: no such file or directory, realpath '${path}'`,
            ) as NodeJS.ErrnoException;
            error.code = 'ENOENT';
            throw error;
          }),
      ),
      readLinkIfSymlink: vi.fn(async () => null),
    },
  });

  return {
    capture,
    command,
    files,
    generateIndexMock,
    indexedDirs,
    readOatConfigMock,
    requestedExcludes,
    writeOatConfigMock,
    writtenConfigs,
    writtenFiles,
  };
}

async function runCommand(
  command: Command,
  args: string[] = [],
  globalArgs: string[] = [],
): Promise<void> {
  const program = new Command()
    .name('oat')
    .option('--json')
    .option('--verbose')
    .option('--cwd <path>')
    .exitOverride();

  const docs = new Command('docs');
  docs.addCommand(command);
  program.addCommand(docs);

  await program.parseAsync([...globalArgs, 'docs', 'generate-index', ...args], {
    from: 'user',
  });
}

describe('createDocsGenerateIndexCommand', () => {
  const createdDirs: string[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    process.exitCode = 0;
  });

  afterEach(async () => {
    process.exitCode = 0;
    await Promise.all(
      createdDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    createdDirs.length = 0;
  });

  describe('configured path resolution', () => {
    it('derives both paths from documentation.root on a bare monorepo-root run', async () => {
      const { command, indexedDirs, writtenFiles } = createHarness({
        cwd: REPO_ROOT,
        config: {
          version: 1,
          documentation: { root: 'apps/docs', tooling: 'fumadocs' },
        },
        directories: [`${REPO_ROOT}/apps/docs`, `${REPO_ROOT}/apps/docs/docs`],
      });

      await runCommand(command);

      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/docs`]);
      expect(writtenFiles).toHaveLength(1);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
      expect(writtenFiles[0]!.content.startsWith(GENERATED_INDEX_WARNING)).toBe(
        true,
      );
      expect(process.exitCode).toBe(0);
    });

    it('derives configured paths identically when invoked from a subdirectory', async () => {
      const { command, indexedDirs, readOatConfigMock, writtenFiles } =
        createHarness({
          cwd: `${REPO_ROOT}/packages/cli`,
        });

      await runCommand(command);

      // Config is read from the repo root, not the CWD, or the derivation
      // would silently depend on where the command was invoked.
      expect(readOatConfigMock).toHaveBeenCalledWith(REPO_ROOT);
      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/docs`]);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
    });

    const explicitCases: Array<{
      name: string;
      cwd: string;
      args: string[];
      expectedDocsDir: string;
      expectedOutput: string;
    }> = [
      {
        name: 'both paths explicit are resolved from the CWD',
        cwd: `${REPO_ROOT}/apps/docs`,
        args: ['--docs-dir', 'docs', '--output', 'index.md'],
        expectedDocsDir: `${REPO_ROOT}/apps/docs/docs`,
        expectedOutput: `${REPO_ROOT}/apps/docs/index.md`,
      },
      {
        name: 'explicit --docs-dir overrides the configured derivation',
        cwd: REPO_ROOT,
        args: ['--docs-dir', 'apps/docs/guides'],
        expectedDocsDir: `${REPO_ROOT}/apps/docs/guides`,
        expectedOutput: `${REPO_ROOT}/apps/docs/index.md`,
      },
      {
        name: 'explicit --output overrides the configured derivation',
        cwd: REPO_ROOT,
        args: ['--output', 'apps/docs/manifest.md'],
        expectedDocsDir: `${REPO_ROOT}/apps/docs/docs`,
        expectedOutput: `${REPO_ROOT}/apps/docs/manifest.md`,
      },
      {
        name: 'explicit relative paths stay CWD-relative, not repo-relative',
        cwd: `${REPO_ROOT}/apps/docs`,
        args: ['--docs-dir', 'docs', '--output', '../../generated/docs.md'],
        expectedDocsDir: `${REPO_ROOT}/apps/docs/docs`,
        expectedOutput: `${REPO_ROOT}/generated/docs.md`,
      },
    ];

    for (const testCase of explicitCases) {
      it(testCase.name, async () => {
        const { command, indexedDirs, writtenFiles } = createHarness({
          cwd: testCase.cwd,
        });

        await runCommand(command, testCase.args);

        expect(indexedDirs).toEqual([testCase.expectedDocsDir]);
        expect(writtenFiles).toHaveLength(1);
        expect(writtenFiles[0]!.path).toBe(testCase.expectedOutput);
      });
    }
  });

  describe('fail-closed configuration', () => {
    it('fails before generation when documentation.root is missing', async () => {
      const {
        capture,
        command,
        generateIndexMock,
        writtenConfigs,
        writtenFiles,
      } = createHarness({
        config: { version: 1, documentation: {} },
      });

      await runCommand(command);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writtenFiles).toHaveLength(0);
      expect(writtenConfigs).toHaveLength(0);
      expect(capture.error.join('\n')).toContain('documentation.root');
      expect(process.exitCode).toBe(2);
    });

    it('fails when documentation.root is blank even if --docs-dir is explicit', async () => {
      const { command, generateIndexMock, writtenFiles } = createHarness({
        config: { version: 1, documentation: { root: '   ' } },
      });

      await runCommand(command, ['--docs-dir', 'apps/docs/docs']);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writtenFiles).toHaveLength(0);
      expect(process.exitCode).toBe(2);
    });

    it('fails when the configured documentation.root is not a directory', async () => {
      const { capture, command, generateIndexMock, writtenFiles } =
        createHarness({
          config: {
            version: 1,
            documentation: { root: 'apps/missing', tooling: 'fumadocs' },
          },
          directories: [],
        });

      await runCommand(command, ['--output', 'generated/docs.md']);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writtenFiles).toHaveLength(0);
      expect(capture.error.join('\n')).toContain('is not a directory');
      expect(capture.error.join('\n')).toContain('apps/missing');
      expect(process.exitCode).toBe(2);
    });

    it('fails when the configured root is unusable even if --docs-dir is explicit', async () => {
      const { capture, command, generateIndexMock, writtenFiles } =
        createHarness({
          config: {
            version: 1,
            documentation: { root: 'apps/missing', tooling: 'fumadocs' },
          },
          directories: [`${REPO_ROOT}/apps/docs/docs`],
        });

      await runCommand(command, ['--docs-dir', 'apps/docs/docs']);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writtenFiles).toHaveLength(0);
      expect(capture.error.join('\n')).toContain('is not a directory');
      expect(process.exitCode).toBe(2);
    });

    it('reports the failure as machine-readable JSON', async () => {
      const { capture, command } = createHarness({
        config: { version: 1, documentation: {} },
      });

      await runCommand(command, [], ['--json']);

      expect(capture.jsonPayloads).toHaveLength(1);
      const payload = capture.jsonPayloads[0] as {
        status: string;
        message: string;
      };
      expect(payload.status).toBe('error');
      expect(payload.message).toContain('documentation.root');
      expect(payload.message).toContain('--docs-dir');
    });
  });

  describe('scaffold-derived safety', () => {
    it('leaves the authored Fumadocs docs/index.md untouched and records the manifest transition', async () => {
      const authored = '---\ntitle: Docs\n---\n\n# Docs\n\n## Contents\n';
      const config = fumadocsScaffoldConfig();
      // Pre-fix seed: documentation.index still points at the authored page.
      config.documentation!.index = 'apps/docs/docs/index.md';

      const { command, files, writtenConfigs, writtenFiles } = createHarness({
        config,
        files: { [`${REPO_ROOT}/apps/docs/docs/index.md`]: authored },
      });

      await runCommand(command);

      expect(writtenFiles).toHaveLength(1);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
      expect(files.get(`${REPO_ROOT}/apps/docs/docs/index.md`)).toBe(authored);

      expect(writtenConfigs).toHaveLength(1);
      expect(writtenConfigs[0]!.repoRoot).toBe(REPO_ROOT);
      expect(writtenConfigs[0]!.config.documentation?.index).toBe(
        'apps/docs/index.md',
      );
    });

    it('does not rewrite config when documentation.index already names the manifest', async () => {
      const { command, writtenConfigs, writtenFiles } = createHarness({
        config: fumadocsScaffoldConfig(),
      });

      await runCommand(command);

      expect(writtenFiles).toHaveLength(1);
      expect(writtenConfigs).toHaveLength(0);
    });

    it('never writes config or mkdocs.yml on an MkDocs scaffold', async () => {
      const mkdocsYaml = 'site_name: Docs\nnav:\n  - Home: index.md\n';
      const { command, files, writeOatConfigMock, writtenFiles } =
        createHarness({
          config: mkdocsScaffoldConfig(),
          files: { [`${REPO_ROOT}/apps/docs/mkdocs.yml`]: mkdocsYaml },
        });

      await runCommand(command);

      expect(writtenFiles).toHaveLength(1);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
      expect(files.get(`${REPO_ROOT}/apps/docs/mkdocs.yml`)).toBe(mkdocsYaml);
      expect(writeOatConfigMock).toHaveBeenCalledTimes(0);
    });

    it('records the manifest when neither tooling nor config is declared', async () => {
      const { command, writtenConfigs } = createHarness({
        config: { version: 1, documentation: { root: 'apps/docs' } },
      });

      await runCommand(command);

      expect(writtenConfigs).toHaveLength(1);
      expect(writtenConfigs[0]!.config.documentation?.index).toBe(
        'apps/docs/index.md',
      );
    });

    it('does not write config when tooling is undeclared but documentation.config is set', async () => {
      const { command, writeOatConfigMock, writtenFiles } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            config: 'apps/docs/next.config.js',
          },
        },
      });

      await runCommand(command);

      expect(writtenFiles).toHaveLength(1);
      expect(writeOatConfigMock).not.toHaveBeenCalled();
    });

    it('records a repo-relative documentation.index for an aliased output path', async () => {
      // Simulates the macOS `/tmp` → `/private/tmp` alias: the operator names
      // the aliased spelling, which must not be persisted into tracked config.
      const existing = new Set([
        `${REPO_ROOT}/apps/docs`,
        `${REPO_ROOT}/apps/docs/docs`,
      ]);
      const aliasConfig = fumadocsScaffoldConfig();
      aliasConfig.documentation!.index = 'apps/docs/docs/index.md';
      const { command, writtenConfigs } = createHarness({
        config: aliasConfig,
        directories: [...existing],
        realpath: async (path: string) => {
          const lexical = path.startsWith('/private')
            ? path.slice('/private'.length)
            : path;
          if (existing.has(lexical)) {
            return `/private${lexical}`;
          }
          const error = new Error('ENOENT') as NodeJS.ErrnoException;
          error.code = 'ENOENT';
          throw error;
        },
      });

      await runCommand(command, [
        '--output',
        `/private${REPO_ROOT}/apps/docs/index.md`,
      ]);

      expect(writtenConfigs).toHaveLength(1);
      expect(writtenConfigs[0]!.config.documentation?.index).toBe(
        'apps/docs/index.md',
      );
    });

    // I1: the plan's `## Current state` carries two overlapping rules that
    // collide on `tooling: 'fumadocs'` + `documentation.config` set. The
    // shipped predicate writes, matching the plan's `## Outcome` ("MkDocs
    // configuration is never touched"), its step 1 (which names only the
    // MkDocs and outside-root early returns), and this repository's own
    // `.oat/config.json`, whose documented bootstrap transition depends on it.
    // Pinned here so the reading is deliberate rather than incidental.
    it('records the manifest for fumadocs even when documentation.config is set', async () => {
      const { command, writtenConfigs } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            config: 'apps/docs/next.config.js',
            index: 'apps/docs/docs/index.md',
          },
        },
      });

      await runCommand(command);

      expect(writtenConfigs).toHaveLength(1);
      expect(writtenConfigs[0]!.config.documentation?.index).toBe(
        'apps/docs/index.md',
      );
      // The tool config itself is untouched.
      expect(writtenConfigs[0]!.config.documentation?.config).toBe(
        'apps/docs/next.config.js',
      );
    });

    // I2: the falsifiable guard for the P0 done-criterion "MkDocs runs never
    // write .oat/config.json". Every scaffold-derived MkDocs fixture also sets
    // `documentation.config`, so the tooling discriminator was previously
    // unreachable evidence; this fixture omits `config` so only the
    // discriminator can produce the zero-write result.
    it('never writes config for mkdocs tooling when documentation.config is absent', async () => {
      const { command, writeOatConfigMock, writtenFiles } = createHarness({
        config: {
          version: 1,
          documentation: { root: 'apps/docs', tooling: 'mkdocs' },
        },
      });

      await runCommand(command);

      expect(writtenFiles).toHaveLength(1);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
      expect(writeOatConfigMock).toHaveBeenCalledTimes(0);
    });

    it('does not persist a documentation.index that escapes the repository', async () => {
      const { command, writeOatConfigMock, writtenFiles } = createHarness({
        config: {
          version: 1,
          documentation: { root: '../shared-docs', tooling: 'fumadocs' },
        },
        directories: ['/tmp/shared-docs', '/tmp/shared-docs/docs'],
      });

      await runCommand(command);

      // The manifest is still written; only the nonportable config value is
      // withheld.
      expect(writtenFiles).toHaveLength(1);
      expect(writtenFiles[0]!.path).toBe('/tmp/shared-docs/index.md');
      expect(writeOatConfigMock).not.toHaveBeenCalled();
    });

    it('does not write config when the output lands outside documentation.root', async () => {
      const { command, writeOatConfigMock, writtenFiles } = createHarness({
        config: fumadocsScaffoldConfig(),
      });

      await runCommand(command, ['--output', 'generated/docs.md']);

      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/generated/docs.md`);
      expect(writeOatConfigMock).toHaveBeenCalledTimes(0);
    });
  });

  describe('output refusals', () => {
    const refusalCases: Array<{
      name: string;
      config: OatConfig;
      args: string[];
      files?: Record<string, string>;
      expectedMessage: string;
    }> = [
      {
        name: 'refuses an --output inside the indexed docs directory',
        config: fumadocsScaffoldConfig(),
        args: ['--output', 'apps/docs/docs/index.md'],
        expectedMessage: 'inside the docs directory',
      },
      {
        name: 'refuses an --output at documentation.config',
        config: mkdocsScaffoldConfig(),
        args: ['--output', 'apps/docs/mkdocs.yml'],
        expectedMessage: 'documentation tool config',
      },
      {
        name: 'refuses a YAML --output path',
        config: fumadocsScaffoldConfig(),
        args: ['--output', 'generated/index.yaml'],
        expectedMessage: 'YAML file',
      },
      {
        name: 'refuses a mixed-case YAML --output path',
        config: fumadocsScaffoldConfig(),
        args: ['--output', 'generated/index.YAML'],
        expectedMessage: 'YAML file',
      },
      {
        name: 'refuses a child directory whose name begins with two dots',
        config: fumadocsScaffoldConfig(),
        args: ['--output', 'apps/docs/docs/..draft/page.md'],
        expectedMessage: 'inside the docs directory',
      },
      {
        name: 'refuses a derived output whose existing file lacks the generated header',
        config: fumadocsScaffoldConfig(),
        args: [],
        files: {
          [`${REPO_ROOT}/apps/docs/index.md`]: '# Hand-authored landing page\n',
        },
        expectedMessage: 'not a generated index',
      },
    ];

    for (const testCase of refusalCases) {
      it(testCase.name, async () => {
        const {
          capture,
          command,
          generateIndexMock,
          writeOatConfigMock,
          writtenFiles,
        } = createHarness({
          config: testCase.config,
          files: testCase.files,
        });

        await runCommand(command, testCase.args);

        expect(generateIndexMock).not.toHaveBeenCalled();
        expect(writtenFiles).toHaveLength(0);
        expect(writeOatConfigMock).not.toHaveBeenCalled();
        expect(capture.error.join('\n')).toContain(testCase.expectedMessage);
        expect(process.exitCode).toBe(1);
      });
    }

    it('allows a sibling directory whose name shares the docs prefix', async () => {
      const { command, generateIndexMock, writtenFiles } = createHarness({
        config: fumadocsScaffoldConfig(),
      });

      await runCommand(command, [
        '--output',
        'apps/docs/docs-archive/index.md',
      ]);

      expect(generateIndexMock).toHaveBeenCalledTimes(1);
      expect(writtenFiles[0]!.path).toBe(
        `${REPO_ROOT}/apps/docs/docs-archive/index.md`,
      );
    });

    it('overwrites an unmarked file when --output names it explicitly', async () => {
      const { command, generateIndexMock, writtenFiles } = createHarness({
        config: fumadocsScaffoldConfig(),
        files: {
          [`${REPO_ROOT}/apps/docs/index.md`]: '# Hand-authored landing page\n',
        },
      });

      await runCommand(command, ['--output', 'apps/docs/index.md']);

      expect(generateIndexMock).toHaveBeenCalledTimes(1);
      expect(writtenFiles).toHaveLength(1);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
      expect(writtenFiles[0]!.content.startsWith(GENERATED_INDEX_WARNING)).toBe(
        true,
      );
    });
  });

  describe('legacy source-root compatibility', () => {
    it('indexes a legacy source root directly when it has no docs child', async () => {
      const { command, indexedDirs, writtenFiles } = createHarness({
        config: {
          version: 1,
          documentation: { root: 'apps/docs/docs', tooling: 'fumadocs' },
        },
        directories: [`${REPO_ROOT}/apps/docs`, `${REPO_ROOT}/apps/docs/docs`],
        // no `${REPO_ROOT}/apps/docs/docs/docs`
      });

      await runCommand(command, ['--output', 'apps/docs/index.md']);

      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/docs`]);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
    });

    it('refuses the bare run on a legacy source root rather than writing into the indexed tree', async () => {
      const { capture, command, generateIndexMock, writtenFiles } =
        createHarness({
          config: {
            version: 1,
            documentation: { root: 'apps/docs/docs', tooling: 'fumadocs' },
          },
          directories: [`${REPO_ROOT}/apps/docs/docs`],
        });

      await runCommand(command);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writtenFiles).toHaveLength(0);
      expect(capture.error.join('\n')).toContain('inside the docs directory');
      expect(process.exitCode).toBe(1);
    });

    it('narrows a source root that itself contains a nested docs directory and reports the derivation', async () => {
      const { capture, command, indexedDirs, writtenFiles } = createHarness({
        config: {
          version: 1,
          documentation: { root: 'apps/docs/docs', tooling: 'fumadocs' },
        },
        directories: [
          `${REPO_ROOT}/apps/docs/docs`,
          `${REPO_ROOT}/apps/docs/docs/docs`,
        ],
      });

      await runCommand(command, [], ['--json']);

      // The `<root>/docs` rule wins over the root itself; `--docs-dir` is the
      // escape hatch when that narrowing is wrong for a legacy layout.
      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/docs/docs`]);
      expect(writtenFiles[0]!.path).toBe(
        `${REPO_ROOT}/apps/docs/docs/index.md`,
      );
      // The plan requires the narrowed derivation to be reported, so the
      // operator can see which directory was actually indexed.
      const payload = capture.jsonPayloads[0] as {
        docsDir: string;
        docsDirSource: string;
      };
      expect(payload.docsDir).toBe(`${REPO_ROOT}/apps/docs/docs/docs`);
      expect(payload.docsDirSource).toBe('config-docs-subdirectory');
    });

    it('reports the derived docs directory in JSON output', async () => {
      const { capture, command, indexedDirs } = createHarness({
        config: {
          version: 1,
          documentation: { root: 'apps/docs', tooling: 'fumadocs' },
        },
        directories: [`${REPO_ROOT}/apps/docs`, `${REPO_ROOT}/apps/docs/docs`],
      });

      await runCommand(command, [], ['--json']);

      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/docs`]);
      const payload = capture.jsonPayloads[0] as {
        status: string;
        docsDir: string;
        docsDirSource: string;
        outputPath: string;
      };
      expect(payload.status).toBe('ok');
      expect(payload.docsDir).toBe(`${REPO_ROOT}/apps/docs/docs`);
      expect(payload.docsDirSource).toBe('config-docs-subdirectory');
      expect(payload.outputPath).toBe(`${REPO_ROOT}/apps/docs/index.md`);
    });

    it('falls back to the configured root when it has no docs child', async () => {
      const { capture, command, indexedDirs } = createHarness({
        config: {
          version: 1,
          documentation: { root: 'apps/docs', tooling: 'fumadocs' },
        },
        // The root exists; only the `docs` child is absent.
        directories: [`${REPO_ROOT}/apps/docs`],
      });

      await runCommand(command, ['--output', 'generated/docs.md'], ['--json']);

      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs`]);
      const payload = capture.jsonPayloads[0] as { docsDirSource: string };
      expect(payload.docsDirSource).toBe('config-root');
    });

    it('reports an explicit --docs-dir as the flag source', async () => {
      const { capture, command, indexedDirs } = createHarness({
        directories: [`${REPO_ROOT}/apps/docs`, `${REPO_ROOT}/apps/docs/docs`],
      });

      await runCommand(command, ['--docs-dir', 'apps/docs/guides'], ['--json']);

      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/guides`]);
      const payload = capture.jsonPayloads[0] as { docsDirSource: string };
      expect(payload.docsDirSource).toBe('flag');
    });

    it('reports the effective excludes in the JSON payload', async () => {
      const { capture, command, requestedExcludes } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            excludes: ['CLAUDE.md', ' drafts/** '],
          },
        },
      });

      await runCommand(
        command,
        ['--exclude', 'CLAUDE.md', '--exclude', 'private/**'],
        ['--json'],
      );

      const payload = capture.jsonPayloads[0] as { excludes: string[] };
      // Merged, trimmed, de-duplicated, first-seen order: exactly the list
      // handed to the generator, so the payload can be read as the reason a
      // page is missing.
      expect(payload.excludes).toEqual([
        'CLAUDE.md',
        'drafts/**',
        'private/**',
      ]);
      expect(requestedExcludes[0]).toEqual(payload.excludes);
    });

    it('names the exclusions when they leave the manifest empty', async () => {
      const { capture, command, writtenFiles } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            excludes: ['**/*.md'],
          },
        },
        entries: [],
      });

      await runCommand(command, []);

      const output = capture.info.join('\n');
      expect(output).toContain('Generated index with 0 entries');
      expect(output).toContain('exclusion pattern');
      expect(output).toContain('**/*.md');
      expect(output).not.toContain('no indexable pages');
      // The command cannot know a pattern actually matched anything -- an empty
      // tree with a pattern that matched nothing reaches this branch too -- so
      // the line must point at the exclusions without blaming them.
      expect(output).not.toContain('left the manifest empty');
      // A report, not a failure: the file is still written, so a stale manifest
      // is never left behind, and the run still succeeds.
      expect(writtenFiles).toHaveLength(1);
      expect(process.exitCode).toBe(0);
    });

    it('says the tree was empty when no exclusions are configured', async () => {
      const { capture, command, writtenFiles } = createHarness({ entries: [] });

      await runCommand(command, []);

      const output = capture.info.join('\n');
      expect(output).toContain('Generated index with 0 entries');
      expect(output).toContain('no indexable pages');
      expect(output).not.toContain('exclusion pattern');
      expect(writtenFiles).toHaveLength(1);
      expect(process.exitCode).toBe(0);
    });

    it('adds no empty-manifest line when pages were indexed', async () => {
      const { capture, command } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            excludes: ['CLAUDE.md'],
          },
        },
      });

      await runCommand(command, []);

      const output = capture.info.join('\n');
      expect(output).toContain('Generated index with 1 entries');
      expect(output).not.toContain('exclusion pattern');
      expect(output).not.toContain('no indexable pages');
    });
  });

  describe('real filesystem end-to-end', () => {
    /**
     * The only tier that runs the production `DEFAULT_FILE_DEPS`: real
     * `realpath`, real `readlink`, real `readFile`, real `writeFile`, real
     * `readOatConfig`/`writeOatConfig`, and the real recursive generator over a
     * real `mkdtemp` repository. Everything else in this suite writes into an
     * in-memory Map where symlinks are structurally invisible, so this tier is
     * what keeps the fakes from drifting away from `fs` semantics.
     */
    async function createRealRepo(documentation: Record<string, unknown>) {
      const repoRoot = await mkdtemp(join(tmpdir(), 'oat-generate-index-e2e-'));
      createdDirs.push(repoRoot);
      const appRoot = join(repoRoot, 'apps', 'docs');

      await mkdir(join(repoRoot, '.git'), { recursive: true });
      await mkdir(join(repoRoot, '.oat'), { recursive: true });
      await mkdir(join(appRoot, 'docs'), { recursive: true });
      await writeFile(
        join(repoRoot, '.oat', 'config.json'),
        `${JSON.stringify({ version: 1, documentation }, null, 2)}\n`,
        'utf8',
      );

      const authored = '---\ntitle: Docs\n---\n\n# Docs\n\n## Contents\n';
      await writeFile(join(appRoot, 'docs', 'index.md'), authored, 'utf8');
      await writeFile(
        join(appRoot, 'docs', 'guide.md'),
        '---\ntitle: Guide\ndescription: How to\n---\n\n# Guide\n',
        'utf8',
      );

      const capture = createLoggerCapture();
      // No `fileDeps` override: the command runs against the real filesystem.
      const command = createDocsGenerateIndexCommand({
        buildCommandContext: (
          globalOptions: GlobalOptions,
        ): CommandContext => ({
          scope: 'all' as Scope,
          dryRun: false,
          verbose: globalOptions.verbose ?? false,
          json: globalOptions.json ?? false,
          cwd: repoRoot,
          home: join(repoRoot, 'home'),
          interactive: !(globalOptions.json ?? false),
          logger: capture.logger,
        }),
      });

      const readConfig = async () =>
        JSON.parse(
          await readFile(join(repoRoot, '.oat', 'config.json'), 'utf8'),
        ) as { documentation?: Record<string, string> };

      return { appRoot, authored, capture, command, readConfig, repoRoot };
    }

    it('reports a stale manifest in check mode without rewriting it', async () => {
      const { appRoot, capture, command } = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      const outputPath = join(appRoot, 'index.md');
      const stale = 'Stale manifest\n';
      await writeFile(outputPath, stale, 'utf8');

      await runCommand(command, ['--check']);

      expect(process.exitCode).toBe(1);
      const message = capture.error.join('\n');
      expect(message).toContain(`stale: ${outputPath}`);
      expect(message).toContain(
        'The file at the default path is not a generated index.',
      );
      expect(message).not.toContain('Rerun without --check');
      await expect(readFile(outputPath, 'utf8')).resolves.toBe(stale);
    });

    it('reports drift for a missing manifest in check mode without creating it', async () => {
      const { appRoot, capture, command, readConfig } = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      const outputPath = join(appRoot, 'index.md');

      await runCommand(command, ['--check'], ['--json']);

      expect(process.exitCode).toBe(1);
      expect(capture.jsonPayloads).toEqual([
        expect.objectContaining({ status: 'drift', check: true, outputPath }),
      ]);
      await expect(stat(outputPath)).rejects.toMatchObject({ code: 'ENOENT' });
      expect((await readConfig()).documentation?.index).toBeUndefined();
    });

    it('checks a current manifest without touching it or recording it in config', async () => {
      const { appRoot, capture, command, repoRoot } = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      const configPath = join(repoRoot, '.oat', 'config.json');
      const config = await readFile(configPath, 'utf8');
      const outputPath = join(appRoot, 'manifest.md');
      const outputArgs = ['--output', 'apps/docs/manifest.md'];
      await runCommand(command, outputArgs);
      expect(process.exitCode).toBe(0);
      expect(await readFile(configPath, 'utf8')).not.toBe(config);
      await writeFile(configPath, config, 'utf8');

      const bytes = await readFile(outputPath);
      expect(bytes.toString('utf8')).toContain('[Guide](docs/guide.md)');
      const oldTime = new Date('2020-01-01T00:00:00Z');
      await utimes(outputPath, oldTime, oldTime);

      await runCommand(command, ['--check', ...outputArgs], ['--json']);

      expect(process.exitCode).toBe(0);
      expect(capture.jsonPayloads).toEqual([
        expect.objectContaining({ status: 'ok', check: true, outputPath }),
      ]);
      await expect(readFile(outputPath)).resolves.toEqual(bytes);
      expect((await stat(outputPath)).mtimeMs).toBe(oldTime.getTime());
      await expect(readFile(configPath, 'utf8')).resolves.toBe(config);
    });

    it.each([
      ['escaping', '- [Outside](../README.md)'],
      ['external', '- [Website](https://example.com)'],
      ['missing', '- [Missing](gone.md)'],
      ['unsupported extension', '- [Image](image.svg)'],
      ['excluded inventory', '- [Draft](draft.md)'],
      ['empty', ''],
      ['prose-only', 'Read the guides below.'],
    ])(
      'uses conserved inventory fallback for %s Contents hints',
      async (_name, body) => {
        const repo = await createRealRepo({
          root: 'apps/docs/docs',
          tooling: 'markdown',
          nonReaderPaths: ['draft.md'],
        });
        const contentRoot = join(repo.appRoot, 'docs');
        await writeFile(
          join(contentRoot, 'index.md'),
          `# Docs\n## Contents\n${body}\n`,
        );
        await writeFile(join(contentRoot, 'z.md'), '# Zulu');
        await writeFile(join(contentRoot, 'a.md'), '# Alpha');
        await writeFile(join(contentRoot, 'draft.md'), '# Draft');
        await writeFile(join(contentRoot, 'image.svg'), '<svg/>');
        await writeFile(join(repo.appRoot, 'README.md'), '# Outside inventory');

        await runCommand(repo.command, ['--output', 'manifest.md']);

        expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
        const manifest = await readFile(
          join(repo.repoRoot, 'manifest.md'),
          'utf8',
        );
        expect(
          manifest.split('\n').filter((line) => line.startsWith('- ')),
        ).toEqual([
          '- [Docs](apps/docs/docs/index.md)',
          '- [Alpha](apps/docs/docs/a.md) [unlisted in Contents]',
          '- [Guide](apps/docs/docs/guide.md) — How to [unlisted in Contents]',
          '- [Zulu](apps/docs/docs/z.md) [unlisted in Contents]',
        ]);
      },
    );

    it('composes Fumadocs MDX nav sync with the Markdown manifest inventory', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      await writeFile(
        join(repo.appRoot, 'source.config.ts'),
        'export default {};',
      );
      await writeFile(
        join(repo.appRoot, 'docs/index.md'),
        '# Docs\n## Contents\n- [Fancy](fancy.mdx)\n- [Guide](guide.md)\n',
      );
      await writeFile(join(repo.appRoot, 'docs/fancy.mdx'), '# Fancy');
      const nav = createDocsNavSyncCommand({
        buildCommandContext: () => ({
          scope: 'all' as Scope,
          dryRun: false,
          verbose: false,
          json: false,
          cwd: repo.repoRoot,
          home: join(repo.repoRoot, 'home'),
          interactive: false,
          logger: repo.capture.logger,
        }),
      });
      await nav.parseAsync(['--target-dir', repo.appRoot], { from: 'user' });
      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      expect(
        JSON.parse(await readFile(join(repo.appRoot, 'docs/meta.json'), 'utf8'))
          .pages,
      ).toEqual(['index', 'fancy', 'guide']);
      await nav.parseAsync(['--target-dir', repo.appRoot, '--check'], {
        from: 'user',
      });
      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);

      await runCommand(repo.command);

      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      const manifest = await readFile(join(repo.appRoot, 'index.md'), 'utf8');
      expect(
        manifest.split('\n').filter((line) => line.startsWith('- ')),
      ).toEqual([
        '- [Docs](docs/index.md)',
        '- [Guide](docs/guide.md) — How to',
      ]);
    });

    it('writes the real manifest, preserves authored bytes, and records a repo-relative index', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
        index: 'apps/docs/docs/index.md',
      });

      // Captured from origin/main's released index.ts (0.3.25), not the new constant.
      const legacyHeader =
        '<!-- AUTOGENERATED by `oat docs generate-index`. Do not hand-edit; changes are clobbered on every `predev` / `prebuild`. -->';
      const outputPath = join(repo.appRoot, 'index.md');
      await writeFile(
        outputPath,
        `${legacyHeader}\n\nstale released manifest\n`,
      );
      await runCommand(repo.command);

      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      const manifest = await readFile(outputPath, 'utf8');
      expect(manifest).not.toContain(legacyHeader);
      expect(manifest).not.toContain('stale released manifest');
      expect(manifest.startsWith(GENERATED_INDEX_WARNING)).toBe(true);
      expect(manifest.split(GENERATED_INDEX_WARNING)).toHaveLength(2);
      expect(manifest).toContain(
        'Fresh Fumadocs apps regenerate this manifest in predev/prebuild',
      );
      expect(manifest).toContain('Guide');

      // Real bytes on disk, not a harness Map entry.
      await expect(
        readFile(join(repo.appRoot, 'docs', 'index.md'), 'utf8'),
      ).resolves.toBe(repo.authored);

      // `mkdtemp` lives under the `/var` → `/private/var` alias on macOS, so
      // this also proves the recorded value survives canonicalization.
      const config = await repo.readConfig();
      expect(config.documentation?.index).toBe('apps/docs/index.md');

      await runCommand(repo.command);
      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      expect(await readFile(outputPath, 'utf8')).toBe(manifest);

      const handAuthored =
        '# Hand authored\n<!-- AUTOGENERATED by another tool -->\n';
      await writeFile(outputPath, handAuthored);
      await runCommand(repo.command);
      expect(process.exitCode).toBe(1);
      expect(repo.capture.error.join('\n')).toContain('not a generated index');
      expect(await readFile(outputPath, 'utf8')).toBe(handAuthored);
    });

    // The manifest is read where it is written (an app root, or anywhere
    // outside a Markdown content root), so each link must resolve from there.
    it.each([
      ['the Fumadocs app root', [], 'apps/docs/index.md'],
      [
        'a separate directory',
        ['--output', 'out/manifest.md'],
        'out/manifest.md',
      ],
    ])(
      'writes manifest links that resolve from %s',
      async (_name, args, output) => {
        const repo = await createRealRepo({
          root: 'apps/docs',
          tooling: 'fumadocs',
        });
        await mkdir(join(repo.appRoot, 'docs', 'nested'), { recursive: true });
        await writeFile(
          join(repo.appRoot, 'docs', 'nested', 'index.md'),
          '---\ntitle: Nested\n---\n\n# Nested\n',
        );
        await mkdir(join(repo.repoRoot, 'out'), { recursive: true });

        await runCommand(repo.command, args);

        expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
        const manifestPath = join(repo.repoRoot, output);
        const manifest = await readFile(manifestPath, 'utf8');
        const targets = [...manifest.matchAll(/\]\(([^)]+)\)/g)].map(
          (match) => match[1]!,
        );
        expect(targets).toHaveLength(3);
        for (const target of targets) {
          const absolute = resolve(dirname(manifestPath), target);
          expect(existsSync(absolute), target).toBe(true);
          expect(absolute, target).not.toBe(manifestPath);
        }
      },
    );

    // A Markdown parser is the oracle: a space ends a link destination and `#`
    // starts a fragment, so a raw prefix such as `My Docs#1/` breaks links.
    it('encodes manifest link destinations that a Markdown parser must resolve', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      const docs = join(repo.repoRoot, 'My Docs#1&copy;');
      await mkdir(docs, { recursive: true });
      await writeFile(join(docs, 'index.md'), '# Docs\n');
      await writeFile(join(docs, 'a guide.md'), '# Guide\n');

      await runCommand(repo.command, [
        '--docs-dir',
        'My Docs#1&copy;',
        '--output',
        'manifest.md',
      ]);

      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      const manifest = await readFile(
        join(repo.repoRoot, 'manifest.md'),
        'utf8',
      );
      const urls: string[] = [];
      const visit = (node: {
        type: string;
        url?: string;
        children?: unknown[];
      }) => {
        if (node.type === 'link' && node.url) urls.push(node.url);
        for (const child of node.children ?? []) visit(child as typeof node);
      };
      visit(unified().use(remarkParse).parse(manifest));
      expect(urls).toHaveLength(2);
      for (const url of urls)
        expect(
          existsSync(join(repo.repoRoot, decodeURIComponent(url))),
          url,
        ).toBe(true);
    });

    // Non-ASCII whitespace must be escaped as UTF-8 bytes; a UTF-16 code unit
    // escape (`%A0`, `%3000`) does not decode back to the filename.
    it('encodes non-ASCII whitespace in manifest links as UTF-8', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      const docs = join(repo.appRoot, 'docs');
      await writeFile(join(docs, 'non\u00a0breaking.md'), '# NBSP\n');
      await writeFile(join(docs, 'wide\u3000space.md'), '# Wide\n');

      await runCommand(repo.command, []);

      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      const manifestPath = join(repo.appRoot, 'index.md');
      const manifest = await readFile(manifestPath, 'utf8');
      const targets = [...manifest.matchAll(/\]\(([^)]+)\)/g)].map(
        (match) => match[1]!,
      );
      expect(targets).toContain('docs/non%C2%A0breaking.md');
      expect(targets).toContain('docs/wide%E3%80%80space.md');
      for (const target of targets)
        expect(
          existsSync(
            resolve(dirname(manifestPath), decodeURIComponent(target)),
          ),
          target,
        ).toBe(true);
    });

    // The prefix comes from where the manifest is actually written, not from a
    // symlinked directory alias in --output.
    it('writes the same manifest links through a symlinked output directory', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      await symlink(repo.appRoot, join(repo.repoRoot, 'alias'), 'dir');

      await runCommand(repo.command, ['--output', 'alias/index.md']);

      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      const manifest = await readFile(join(repo.appRoot, 'index.md'), 'utf8');
      expect(
        [...manifest.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]),
      ).toEqual(['docs/index.md', 'docs/guide.md']);
    });

    it('requires explicit Markdown output and indexes the full literal root', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'markdown',
        index: 'apps/docs/index.md',
      });
      const authored =
        '# Handbook\n\nAudience: maintainers.\n\n## Contents\n\n- [Guide](docs/guide.md)\n';
      const beforeConfig = await readFile(
        join(repo.repoRoot, '.oat', 'config.json'),
        'utf8',
      );
      await runCommand(repo.command);
      expect(process.exitCode).toBe(1);
      expect(repo.capture.error.join('\n')).toContain(
        'Markdown documentation uses an authored index',
      );
      await expect(
        readFile(join(repo.appRoot, 'index.md'), 'utf8'),
      ).rejects.toThrow();

      await writeFile(join(repo.appRoot, 'index.md'), authored);

      await runCommand(repo.command, ['--output', 'manifest.md']);
      expect(process.exitCode).toBe(0);
      const manifest = await readFile(
        join(repo.repoRoot, 'manifest.md'),
        'utf8',
      );
      expect(manifest).toContain('Markdown has no automatic manifest hooks');
      expect(manifest).not.toContain('predev/prebuild');
      expect(manifest).toContain('[Handbook](apps/docs/index.md)');
      expect(manifest).toContain('[Guide](apps/docs/docs/guide.md)');
      await expect(
        readFile(join(repo.repoRoot, '.oat', 'config.json'), 'utf8'),
      ).resolves.toBe(beforeConfig);
      await expect(
        readFile(join(repo.appRoot, 'index.md'), 'utf8'),
      ).resolves.toBe(authored);
    });

    it.each([
      'index.md',
      'other.md',
      'alias.md',
      'outside-index.md',
      'outside-alias.md',
    ])(
      'protects configured Markdown content and authored index with narrowed source: %s',
      async (target) => {
        const repo = await createRealRepo({
          root: 'apps/docs',
          tooling: 'markdown',
          index: target.startsWith('outside')
            ? 'authored.md'
            : 'apps/docs/index.md',
        });
        const authored =
          '# Handbook\n\nAudience: maintainers. Ownership: docs team.\n';
        const indexPath = target.startsWith('outside')
          ? join(repo.repoRoot, 'authored.md')
          : join(repo.appRoot, 'index.md');
        await writeFile(indexPath, authored);
        const beforeConfig = await readFile(
          join(repo.repoRoot, '.oat', 'config.json'),
          'utf8',
        );
        let output = join(repo.appRoot, target);
        if (target === 'alias.md' || target === 'outside-alias.md') {
          output = join(repo.repoRoot, target);
          await symlink(indexPath, output);
        } else if (target === 'outside-index.md') {
          output = indexPath;
        }
        await runCommand(repo.command, [
          '--docs-dir',
          'apps/docs/docs',
          '--output',
          output,
        ]);
        expect(process.exitCode).toBe(1);
        expect(repo.capture.error.join('\n')).toContain(
          'protected Markdown documentation',
        );
        await expect(readFile(indexPath, 'utf8')).resolves.toBe(authored);
        await expect(
          readFile(join(repo.repoRoot, '.oat', 'config.json'), 'utf8'),
        ).resolves.toBe(beforeConfig);
      },
    );

    it('allows explicit Fumadocs output at its configured index and retains manifest transition', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
        index: 'apps/docs/index.md',
      });
      await writeFile(
        join(repo.appRoot, 'index.md'),
        '# Previous manifest destination\n',
      );
      await runCommand(repo.command, ['--output', 'apps/docs/index.md']);
      expect(process.exitCode).toBe(0);
      expect(await readFile(join(repo.appRoot, 'index.md'), 'utf8')).toContain(
        GENERATED_INDEX_WARNING,
      );
      expect((await repo.readConfig()).documentation?.index).toBe(
        'apps/docs/index.md',
      );
      await expect(
        readFile(join(repo.appRoot, 'docs', 'index.md'), 'utf8'),
      ).resolves.toBe(repo.authored);
    });

    it('records documentation.index as the only config change (GitHub #311)', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
      });
      const configPath = join(repo.repoRoot, '.oat', 'config.json');
      // `git` precedes `projects`, the reverse of the normalizer's fixed
      // order, so a normalizing rewrite would reorder unrelated keys.
      const before = {
        version: 1,
        git: { defaultBranch: 'main' },
        projects: { root: '.oat/projects/shared' },
        documentation: { tooling: 'fumadocs', root: 'apps/docs' },
      };
      await writeFile(
        configPath,
        `${JSON.stringify(before, null, 2)}\n`,
        'utf8',
      );

      await runCommand(repo.command);

      expect(process.exitCode).toBe(0);
      expect(await readFile(configPath, 'utf8')).toBe(
        `${JSON.stringify(
          {
            ...before,
            documentation: {
              ...before.documentation,
              index: 'apps/docs/index.md',
            },
          },
          null,
          2,
        )}\n`,
      );
    });

    it('drops configured and flag exclusions from the real manifest', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
        excludes: ['**/CLAUDE.md'],
      });

      // Non-page Markdown at depth plus a whole directory: the two shapes
      // issue #239 asks for, written to the real tree the generator walks.
      await mkdir(join(repo.appRoot, 'docs', 'drafts'), { recursive: true });
      await writeFile(
        join(repo.appRoot, 'docs', 'drafts', 'wip.md'),
        '---\ntitle: Wip\n---\n',
        'utf8',
      );
      await writeFile(
        join(repo.appRoot, 'docs', 'CLAUDE.md'),
        '---\ntitle: Agent Notes\n---\n',
        'utf8',
      );

      await runCommand(repo.command, ['--exclude', 'drafts/']);

      expect(process.exitCode).toBe(0);
      const manifest = await readFile(join(repo.appRoot, 'index.md'), 'utf8');
      expect(manifest).toContain('Guide');
      // Config-sourced and flag-sourced exclusions both took effect...
      expect(manifest).not.toContain('Agent Notes');
      expect(manifest).not.toContain('Wip');
      // ...and the directory emptied by exclusion emitted no heading.
      expect(manifest).not.toContain('Drafts');
    });

    it('refuses a real symlinked --output that resolves into the docs tree', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
        index: 'apps/docs/index.md',
      });
      await symlink(
        join(repo.appRoot, 'docs'),
        join(repo.appRoot, 'alias'),
        'dir',
      );

      await runCommand(repo.command, ['--output', 'apps/docs/alias/index.md']);

      expect(process.exitCode).toBe(1);
      expect(repo.capture.error.join('\n')).toContain(
        'inside the docs directory',
      );
      await expect(
        readFile(join(repo.appRoot, 'docs', 'index.md'), 'utf8'),
      ).resolves.toBe(repo.authored);
      // Nothing was generated, so no manifest exists at the app root.
      await expect(
        readFile(join(repo.appRoot, 'index.md'), 'utf8'),
      ).rejects.toThrow();
      const config = await repo.readConfig();
      expect(config.documentation?.index).toBe('apps/docs/index.md');
    });

    it('follows a real output symlink that points outside the docs tree', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
        index: 'apps/docs/index.md',
      });
      const linkTarget = join(repo.repoRoot, 'generated', 'manifest.md');
      await mkdir(join(repo.repoRoot, 'generated'), { recursive: true });
      await symlink(linkTarget, join(repo.appRoot, 'index.md'));

      await runCommand(repo.command);

      expect(process.exitCode).toBe(0);
      // The real `writeFile` followed the link, so the destination holds the
      // manifest -- the behavior `canonicalize` is written to reason about.
      const written = await readFile(linkTarget, 'utf8');
      expect(written.startsWith(GENERATED_INDEX_WARNING)).toBe(true);
      await expect(
        readFile(join(repo.appRoot, 'docs', 'index.md'), 'utf8'),
      ).resolves.toBe(repo.authored);
      // The resolved destination sits outside `documentation.root`, so the
      // manifest transition is ineligible and config is untouched.
      const config = await repo.readConfig();
      expect(config.documentation?.index).toBe('apps/docs/index.md');
      // Links resolve from the configured path the manifest is read through.
      for (const [, target] of written.matchAll(/\]\(([^)]+)\)/g))
        expect(existsSync(join(repo.appRoot, target!)), target).toBe(true);
    });
    // When the run records a file-symlink target in `documentation.index`,
    // links resolve from that recorded path, which is where readers open it.
    it('writes links that resolve from a recorded file-symlink target', async () => {
      const repo = await createRealRepo({
        root: 'apps/docs',
        tooling: 'fumadocs',
        index: 'apps/docs/index.md',
      });
      const linkTarget = join(repo.appRoot, 'generated', 'manifest.md');
      await mkdir(join(repo.appRoot, 'generated'), { recursive: true });
      await symlink(linkTarget, join(repo.appRoot, 'index.md'));

      await runCommand(repo.command);

      expect(process.exitCode, repo.capture.error.join('\n')).toBe(0);
      const config = await repo.readConfig();
      expect(config.documentation?.index).toBe(
        'apps/docs/generated/manifest.md',
      );
      const written = await readFile(linkTarget, 'utf8');
      const targets = [...written.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
      expect(targets.length).toBeGreaterThan(0);
      for (const target of targets)
        expect(
          existsSync(resolve(repo.repoRoot, 'apps/docs/generated', target)),
          target,
        ).toBe(true);
    });
  });

  describe('real filesystem symlink refusals', () => {
    interface LinkHarness {
      appRoot: string;
      capture: ReturnType<typeof createLoggerCapture>;
      generateIndexMock: ReturnType<typeof vi.fn>;
      program: Command;
      repoRoot: string;
      writeFileMock: ReturnType<typeof vi.fn>;
    }

    async function createLinkHarness(): Promise<LinkHarness> {
      const repoRoot = await mkdtemp(
        join(tmpdir(), 'oat-generate-index-link-'),
      );
      const appRoot = join(repoRoot, 'apps', 'docs');
      await mkdir(join(appRoot, 'docs'), { recursive: true });

      const capture = createLoggerCapture();
      const generateIndexMock = vi.fn(async () => [
        { title: 'Home', path: 'index.md', description: 'Welcome' },
      ]);
      const writeFileMock = vi.fn(async () => undefined);

      const program = createDocsGenerateIndexCommand({
        buildCommandContext: (
          globalOptions: GlobalOptions,
        ): CommandContext => ({
          scope: 'all' as Scope,
          dryRun: false,
          verbose: globalOptions.verbose ?? false,
          json: globalOptions.json ?? false,
          cwd: repoRoot,
          home: '/tmp/home',
          interactive: !(globalOptions.json ?? false),
          logger: capture.logger,
        }),
        fileDeps: {
          generateIndex: generateIndexMock,
          renderIndex: vi.fn(() => '- [Home](index.md)\n'),
          writeFile: writeFileMock,
          readOatConfig: vi.fn(async () => fumadocsScaffoldConfig()),
          writeOatConfig: vi.fn(async () => undefined),
          resolveRepoRoot: vi.fn(async () => repoRoot),
          dirExists,
          readFileIfPresent: vi.fn(async (path: string) => {
            try {
              return await readFile(path, 'utf8');
            } catch {
              return null;
            }
          }),
          realpath,
          readLinkIfSymlink,
        },
      });

      return {
        appRoot,
        capture,
        generateIndexMock,
        program,
        repoRoot,
        writeFileMock,
      };
    }

    it('refuses an --output that reaches the docs tree through a live symlink', async () => {
      const harness = await createLinkHarness();
      createdDirs.push(harness.repoRoot);
      const authored = '---\ntitle: Docs\n---\n\n# Docs\n';
      await writeFile(
        join(harness.appRoot, 'docs', 'index.md'),
        authored,
        'utf8',
      );
      await symlink(
        join(harness.appRoot, 'docs'),
        join(harness.appRoot, 'link'),
        'dir',
      );

      await runCommand(harness.program, [
        '--output',
        'apps/docs/link/index.md',
      ]);

      expect(harness.generateIndexMock).not.toHaveBeenCalled();
      expect(harness.writeFileMock).not.toHaveBeenCalled();
      expect(harness.capture.error.join('\n')).toContain(
        'inside the docs directory',
      );
      expect(process.exitCode).toBe(1);
      await expect(
        readFile(join(harness.appRoot, 'docs', 'index.md'), 'utf8'),
      ).resolves.toBe(authored);
    });

    it('refuses a dangling symlink whose destination is inside the docs tree', async () => {
      const harness = await createLinkHarness();
      createdDirs.push(harness.repoRoot);
      // `docs/new.md` does not exist, so `realpath` reports ENOENT — but a
      // write through the link would still land inside the indexed tree.
      await symlink(
        join(harness.appRoot, 'docs', 'new.md'),
        join(harness.appRoot, 'index.md'),
      );

      await runCommand(harness.program);

      expect(harness.generateIndexMock).not.toHaveBeenCalled();
      expect(harness.writeFileMock).not.toHaveBeenCalled();
      expect(harness.capture.error.join('\n')).toContain(
        'inside the docs directory',
      );
      expect(process.exitCode).toBe(1);
      await expect(
        readFile(join(harness.appRoot, 'docs', 'new.md'), 'utf8'),
      ).rejects.toThrow();
    });

    it('refuses a relative dangling link resolved through a symlinked parent', async () => {
      const harness = await createLinkHarness();
      createdDirs.push(harness.repoRoot);
      // `links` → `docs/sub`, and `links/index.md` → `../new.md`. Resolved
      // lexically that is `apps/docs/new.md` (outside the docs tree); resolved
      // in filesystem order it is `apps/docs/docs/new.md`, inside it.
      await mkdir(join(harness.appRoot, 'docs', 'sub'), { recursive: true });
      await symlink(
        join(harness.appRoot, 'docs', 'sub'),
        join(harness.appRoot, 'links'),
        'dir',
      );
      await symlink('../new.md', join(harness.appRoot, 'links', 'index.md'));

      await runCommand(harness.program, [
        '--output',
        'apps/docs/links/index.md',
      ]);

      expect(harness.generateIndexMock).not.toHaveBeenCalled();
      expect(harness.writeFileMock).not.toHaveBeenCalled();
      expect(harness.capture.error.join('\n')).toContain(
        'inside the docs directory',
      );
      expect(process.exitCode).toBe(1);
    });

    it('refuses a Markdown --output that is a symlink to a YAML file', async () => {
      const harness = await createLinkHarness();
      createdDirs.push(harness.repoRoot);
      const yamlPath = join(harness.repoRoot, 'navigation.YAML');
      await writeFile(yamlPath, 'nav: []\n', 'utf8');
      await symlink(yamlPath, join(harness.repoRoot, 'manifest.md'));

      await runCommand(harness.program, ['--output', 'manifest.md']);

      expect(harness.generateIndexMock).not.toHaveBeenCalled();
      expect(harness.writeFileMock).not.toHaveBeenCalled();
      expect(harness.capture.error.join('\n')).toContain('YAML file');
      expect(process.exitCode).toBe(1);
      await expect(readFile(yamlPath, 'utf8')).resolves.toBe('nav: []\n');
    });
  });

  describe('symlink chain and configured-root tolerance', () => {
    /**
     * Absolute paths the chain harness treats as ordinary, already-real
     * directories. Anything else is unresolvable, which is what drives
     * `canonicalize` into its parent-first link walk.
     */
    const CHAIN_REAL_PATHS = [
      REPO_ROOT,
      `${REPO_ROOT}/apps/docs`,
      `${REPO_ROOT}/apps/docs/docs`,
    ];

    function createChainHarness(
      overrides: {
        readLinkIfSymlink?: (path: string) => Promise<string | null>;
        realpath?: (path: string) => Promise<string>;
        /**
         * Makes exactly this path the head of an endless symlink chain: it is
         * the only real path that stops resolving, and only it and the
         * `link-*` hops it spawns are symlinks. Every other candidate resolves
         * normally, so a case built this way exercises exactly one
         * `canonicalize` caller. The older shape -- `realpath` always ENOENT
         * and every candidate a link -- tripped the cap on whichever path was
         * canonicalized first, which is the docs directory, whatever flag the
         * case passed.
         */
        chainTarget?: string;
      } = {},
    ) {
      const capture = createLoggerCapture();
      const generateIndexMock = vi.fn(async () => [
        { title: 'Home', path: 'index.md', description: 'Welcome' },
      ]);
      const writeFileMock = vi.fn(async () => undefined);
      const enoent = () => {
        const error = new Error('ENOENT') as NodeJS.ErrnoException;
        error.code = 'ENOENT';
        throw error;
      };

      let hop = 0;

      const command = createDocsGenerateIndexCommand({
        buildCommandContext: (
          globalOptions: GlobalOptions,
        ): CommandContext => ({
          scope: 'all' as Scope,
          dryRun: false,
          verbose: globalOptions.verbose ?? false,
          json: globalOptions.json ?? false,
          cwd: REPO_ROOT,
          home: '/tmp/home',
          interactive: !(globalOptions.json ?? false),
          logger: capture.logger,
        }),
        fileDeps: {
          generateIndex: generateIndexMock,
          renderIndex: vi.fn(() => '- [Home](index.md)\n'),
          writeFile: writeFileMock,
          readOatConfig: vi.fn(async () => fumadocsScaffoldConfig()),
          writeOatConfig: vi.fn(async () => undefined),
          resolveRepoRoot: vi.fn(async () => REPO_ROOT),
          dirExists: vi.fn(async (path: string) =>
            [`${REPO_ROOT}/apps/docs`, `${REPO_ROOT}/apps/docs/docs`].includes(
              path,
            ),
          ),
          readFileIfPresent: vi.fn(async () => null),
          realpath: vi.fn(
            overrides.realpath ??
              (overrides.chainTarget === undefined
                ? async () => enoent()
                : async (path: string) => {
                    if (
                      path !== overrides.chainTarget &&
                      CHAIN_REAL_PATHS.includes(path)
                    ) {
                      return path;
                    }
                    return enoent();
                  }),
          ),
          readLinkIfSymlink: vi.fn(
            overrides.readLinkIfSymlink ??
              (overrides.chainTarget === undefined
                ? async () => null
                : async (path: string) =>
                    path === overrides.chainTarget ||
                    basename(path).startsWith('link-')
                      ? `link-${hop++}`
                      : null),
          ),
        },
      });

      return { capture, command, generateIndexMock, writeFileMock };
    }

    it('fails closed when the symlink chain exceeds the hop cap', async () => {
      // Reshaped so the chain is on the *output* path alone. Before the role
      // was threaded through `canonicalize`, this case tripped the cap on the
      // derived docs directory while appearing to exercise `--output`; it now
      // pins the `--output` advice for the caller that actually owns it.
      const { capture, command, generateIndexMock, writeFileMock } =
        createChainHarness({
          chainTarget: `${REPO_ROOT}/apps/docs/manifest.md`,
        });

      await runCommand(command, ['--output', 'apps/docs/manifest.md']);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writeFileMock).not.toHaveBeenCalled();
      const message = capture.error.join('\n');
      expect(message).toContain('symlink chain');
      expect(message).toContain(`${REPO_ROOT}/apps/docs/manifest.md`);
      expect(message).toContain('Pass --output');
      expect(process.exitCode).toBe(1);
    });

    it('names the derived docs directory and its config repair at the hop cap', async () => {
      const { capture, command, generateIndexMock, writeFileMock } =
        createChainHarness({
          chainTarget: `${REPO_ROOT}/apps/docs/docs`,
        });

      await runCommand(command, []);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writeFileMock).not.toHaveBeenCalled();
      const message = capture.error.join('\n');
      expect(message).toContain('symlink chain');
      expect(message).toContain(`${REPO_ROOT}/apps/docs/docs`);
      expect(message).toContain('--docs-dir');
      expect(message).toContain('documentation.root');
      // `--output` cannot move a chain that is on the docs directory.
      expect(message).not.toContain('Pass --output');
      // Unusable path *configuration*, like the other `documentation.root`
      // failures in this command.
      expect(process.exitCode).toBe(2);
    });

    it('names an explicit --docs-dir at the hop cap and keeps it a flag error', async () => {
      const { capture, command, generateIndexMock, writeFileMock } =
        createChainHarness({
          chainTarget: `${REPO_ROOT}/apps/docs/guides`,
        });

      await runCommand(command, ['--docs-dir', 'apps/docs/guides']);

      expect(generateIndexMock).not.toHaveBeenCalled();
      expect(writeFileMock).not.toHaveBeenCalled();
      const message = capture.error.join('\n');
      expect(message).toContain('symlink chain');
      expect(message).toContain(`${REPO_ROOT}/apps/docs/guides`);
      expect(message).toContain('--docs-dir');
      expect(message).not.toContain('Pass --output');
      // An operator-supplied path stays an actionable flag error, so no config
      // repair is advertised.
      expect(message).not.toContain('oat config set');
      expect(process.exitCode).toBe(1);
    });

    it('still writes when both paths are explicit and the configured root is unresolvable', async () => {
      const { capture, command, generateIndexMock, writeFileMock } =
        createChainHarness({
          realpath: async (path: string) => {
            if (path === `${REPO_ROOT}/apps/docs`) {
              const error = new Error('ELOOP') as NodeJS.ErrnoException;
              error.code = 'ELOOP';
              throw error;
            }
            const error = new Error('ENOENT') as NodeJS.ErrnoException;
            error.code = 'ENOENT';
            throw error;
          },
        });

      // Both explicit paths live outside the unresolvable configured root, so
      // only the config-write eligibility check depends on it.
      await runCommand(command, [
        '--docs-dir',
        'generated/docs',
        '--output',
        'generated/docs.md',
      ]);

      expect(capture.error).toHaveLength(0);
      expect(generateIndexMock).toHaveBeenCalledTimes(1);
      expect(writeFileMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('exclusions', () => {
    it('passes no exclusions when neither config nor flags supply any', async () => {
      const { command, requestedExcludes } = createHarness();

      await runCommand(command);

      expect(requestedExcludes).toEqual([[]]);
      expect(process.exitCode).toBe(0);
    });

    it('applies config-sourced excludes with no flags', async () => {
      const { command, requestedExcludes } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            excludes: ['**/CLAUDE.md', 'drafts/'],
          },
        },
      });

      await runCommand(command);

      expect(requestedExcludes).toEqual([['**/CLAUDE.md', 'drafts/']]);
    });

    it('accumulates repeated --exclude flags in order', async () => {
      const { command, requestedExcludes } = createHarness();

      await runCommand(command, [
        '--exclude',
        '**/CLAUDE.md',
        '--exclude',
        'drafts/',
      ]);

      expect(requestedExcludes).toEqual([['**/CLAUDE.md', 'drafts/']]);
    });

    it('extends rather than replaces config excludes', async () => {
      const { command, requestedExcludes } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            excludes: ['**/CLAUDE.md'],
          },
        },
      });

      await runCommand(command, ['--exclude', 'drafts/']);

      // The configured entry survives; the flag is appended after it.
      expect(requestedExcludes).toEqual([['**/CLAUDE.md', 'drafts/']]);
    });

    it('collapses a flag that repeats a configured exclude', async () => {
      const { command, requestedExcludes } = createHarness({
        config: {
          version: 1,
          documentation: {
            root: 'apps/docs',
            tooling: 'fumadocs',
            excludes: ['drafts/'],
          },
        },
      });

      await runCommand(command, ['--exclude', ' drafts/ ']);

      expect(requestedExcludes).toEqual([['drafts/']]);
    });

    it('leaves path resolution untouched', async () => {
      const { command, indexedDirs, writtenFiles } = createHarness();

      await runCommand(command, ['--exclude', 'drafts/']);

      // Same derivation as the bare run: exclusion never feeds path resolution.
      expect(indexedDirs).toEqual([`${REPO_ROOT}/apps/docs/docs`]);
      expect(writtenFiles[0]!.path).toBe(`${REPO_ROOT}/apps/docs/index.md`);
      expect(process.exitCode).toBe(0);
    });
  });

  describe('generated header handling', () => {
    it('writes a single autogenerated header on repeated runs', async () => {
      const { command, writtenFiles } = createHarness({
        config: fumadocsScaffoldConfig(),
      });

      await runCommand(command);
      await runCommand(command);

      expect(writtenFiles).toHaveLength(2);
      for (const file of writtenFiles) {
        expect(file.content.startsWith(GENERATED_INDEX_WARNING)).toBe(true);
        expect(file.content.split(GENERATED_INDEX_WARNING)).toHaveLength(2);
      }
      expect(writtenFiles[1]!.content).toBe(writtenFiles[0]!.content);
    });

    it('overwrites stale on-disk index output with a single correct header', async () => {
      const repoRoot = await mkdtemp(join(tmpdir(), 'oat-generate-index-'));
      createdDirs.push(repoRoot);
      const appRoot = join(repoRoot, 'apps', 'docs');
      await mkdir(join(appRoot, 'docs'), { recursive: true });

      const outputPath = join(appRoot, 'index.md');
      await writeFile(
        outputPath,
        `${GENERATED_INDEX_WARNING}\n\nstale content\n${GENERATED_INDEX_WARNING}`,
        'utf8',
      );

      const program = createDocsGenerateIndexCommand({
        buildCommandContext: (
          globalOptions: GlobalOptions,
        ): CommandContext => ({
          scope: 'all' as Scope,
          dryRun: false,
          verbose: globalOptions.verbose ?? false,
          json: globalOptions.json ?? false,
          cwd: repoRoot,
          home: '/tmp/home',
          interactive: !(globalOptions.json ?? false),
          logger: createLoggerCapture().logger,
        }),
        fileDeps: {
          generateIndex: vi.fn(async () => [
            { title: 'Home', path: 'index.md', description: 'Welcome' },
          ]),
          renderIndex: vi.fn(() => '- [Home](index.md) — Welcome\n'),
          writeFile,
          readOatConfig: vi.fn(async () => fumadocsScaffoldConfig()),
          writeOatConfig: vi.fn(async () => undefined),
          resolveRepoRoot: vi.fn(async () => repoRoot),
          dirExists,
          readFileIfPresent: vi.fn(async (path: string) => {
            try {
              return await readFile(path, 'utf8');
            } catch {
              return null;
            }
          }),
          realpath,
          readLinkIfSymlink,
        },
      });

      await runCommand(program);

      const content = await readFile(outputPath, 'utf8');
      expect(content.startsWith(GENERATED_INDEX_WARNING)).toBe(true);
      expect(content.split(GENERATED_INDEX_WARNING)).toHaveLength(2);
      expect(content).toContain('- [Home](index.md) — Welcome');
      expect(content).not.toContain('stale content');
    });
  });
});
