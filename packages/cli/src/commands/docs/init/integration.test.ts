import { execFileSync } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import { createLoggerCapture } from '@commands/__tests__/helpers';
import { checkDocs } from '@commands/docs/check/checker';
import { createDocsNavSyncCommand } from '@commands/docs/nav/sync';
import { resolveAssetsRoot } from '@fs/assets';
import { DOCS_FENCES } from '@open-agent-toolkit/docs-transforms';
import { OAT_VERSION } from '@shared/oat-version';
import { Command } from 'commander';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import { createDocsInitCommand } from './index';
import { scaffoldDocsApp } from './scaffold';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(THIS_DIR, '..', '..', '..', '..', '..', '..');

async function bundleAssets(): Promise<string> {
  const { execSync } = await import('node:child_process');
  // Tests also write files beside the assets, so give them a folder of their own.
  const parent = await mkdtemp(join(tmpdir(), 'oat-assets-integration-'));
  const assetsDir = join(parent, 'assets');
  await mkdir(assetsDir);
  execSync('bash packages/cli/scripts/bundle-assets.sh', {
    cwd: REPO_ROOT,
    stdio: 'pipe',
    env: { ...process.env, OAT_ASSETS_DIR: assetsDir },
  });
  return assetsDir;
}

async function collectFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(fullPath)));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

describe('scaffold integration', () => {
  const createdRoots: string[] = [];
  let assetsRoot: string;

  afterEach(async () => {
    const toClean = [...createdRoots];
    if (assetsRoot) toClean.push(dirname(assetsRoot));
    await Promise.all(
      toClean.map((root) => rm(root, { recursive: true, force: true })),
    );
    createdRoots.length = 0;
  });

  it.each([
    ['fumadocs', false],
    ['mkdocs', false],
    ['fumadocs', true],
    ['mkdocs', true],
  ] as const)(
    'fresh %s init and its build guard execute with source workspace=%s',
    { timeout: 60_000 },
    async (framework, sourceWorkspace) => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-fresh-build-'));
      createdRoots.push(root);
      const target = 'apps/docs site';
      const appRoot = join(root, target);
      const cli = `${JSON.stringify(join(REPO_ROOT, 'node_modules/.bin/tsx'))} --tsconfig ${JSON.stringify(join(REPO_ROOT, 'packages/cli/tsconfig.json'))} ${JSON.stringify(join(REPO_ROOT, 'packages/cli/src/index.ts'))}`;
      await mkdir(join(root, '.oat'), { recursive: true });
      await mkdir(join(root, 'old/docs'), { recursive: true });
      await writeFile(
        join(root, 'old/docs/meta.json'),
        '{"pages":["authored"]}',
      );
      await writeFile(
        join(root, '.oat/config.json'),
        JSON.stringify({
          version: 1,
          documentation: {
            root: 'old',
            tooling: framework,
            navOwner: 'hand-authored',
            unknown: 'preserve',
          },
        }),
      );
      await writeFile(
        join(root, 'package.json'),
        JSON.stringify({
          private: true,
          scripts: { 'cli:source': cli },
        }),
      );
      await writeFile(
        join(root, 'pnpm-workspace.yaml'),
        'packages:\n  - apps/*\n',
      );
      execFileSync('git', ['init', '-q', root]);
      if (sourceWorkspace) {
        for (const name of [
          'cli',
          'docs-config',
          'docs-theme',
          'docs-transforms',
        ]) {
          await mkdir(join(root, 'packages', name), { recursive: true });
          await writeFile(join(root, 'packages', name, 'package.json'), '{}');
        }
      }
      const capture = createLoggerCapture();
      const program = new Command().addCommand(
        createDocsInitCommand({
          buildCommandContext: () => ({
            scope: 'project',
            cwd: root,
            home: root,
            interactive: false,
            dryRun: false,
            json: true,
            verbose: false,
            logger: capture.logger,
          }),
          resolveAssetsRoot: async () => assetsRoot,
        }),
      );
      const priorExit = process.exitCode;
      try {
        process.exitCode = undefined;
        await program.parseAsync(
          [
            'init',
            '--framework',
            framework,
            '--target-dir',
            target,
            '--yes',
            '--lint',
            'none',
            '--format',
            'none',
            ...(sourceWorkspace ? [] : ['--no-root-patch']),
          ],
          { from: 'user' },
        );
        expect(capture.jsonPayloads).toEqual([
          expect.objectContaining({ status: 'ok' }),
        ]);
        expect(process.exitCode ?? 0).toBe(0);
      } finally {
        process.exitCode = priorExit;
      }
      const config = JSON.parse(
        await readFile(join(root, '.oat/config.json'), 'utf8'),
      );
      expect(config.documentation).toMatchObject({
        root: target,
        navOwner: 'nav-sync',
        unknown: 'preserve',
      });
      expect(await readFile(join(root, 'old/docs/meta.json'), 'utf8')).toBe(
        '{"pages":["authored"]}',
      );
      if (framework === 'fumadocs') {
        expect(capture.jsonPayloads[0]).toMatchObject({
          rootPackagePatch: sourceWorkspace
            ? { status: 'skipped', reason: 'no-build-script' }
            : { status: 'disabled' },
          installationAdvice: [
            expect.stringContaining(
              'effective install-root pnpm-workspace.yaml',
            ),
            expect.stringContaining(
              '--no-root-patch controls root scripts only',
            ),
          ],
        });
        await expect(
          readFile(join(appRoot, 'pnpm-workspace.yaml'), 'utf8'),
        ).rejects.toThrow();
        expect(await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8')).toBe(
          'packages:\n  - apps/*\n',
        );
        expect(
          JSON.parse(await readFile(join(appRoot, 'docs/meta.json'), 'utf8'))
            .pages,
        ).toEqual(['index', 'getting-started', 'contributing']);
      } else {
        const mkdocs = parseYaml(
          await readFile(join(appRoot, 'mkdocs.yml'), 'utf8'),
        );
        expect(mkdocs.nav).toEqual([
          { Home: 'index.md' },
          { 'Getting Started': 'getting-started.md' },
          {
            Contributing: [
              'contributing/index.md',
              { 'Authoring Contract': 'contributing.md' },
              { 'Docs Toolchain': 'contributing/docs-toolchain.md' },
            ],
          },
        ]);
        const contributorNav = mkdocs.nav[2].Contributing;
        const sourcePaths: string[] = [
          contributorNav[0],
          contributorNav[1]['Authoring Contract'],
          contributorNav[2]['Docs Toolchain'],
        ];
        // MkDocs 1.6.1 files.py destination mapping, independently confirmed
        // with its real build. Default directory URLs overwrite
        // the authoring contract with the child index; .html URLs keep both.
        const destinations = sourcePaths.map((source) => {
          if (mkdocs.use_directory_urls === false)
            return source.replace(/\.md$/, '.html');
          return source
            .replace(/\.md$/, '/index.html')
            .replace(/\/index\/index\.html$/, '/index.html');
        });
        expect(destinations).toEqual([
          'contributing/index.html',
          'contributing.html',
          'contributing/docs-toolchain.html',
        ]);
        expect(new Set(destinations).size).toBe(3);
      }
      const appAgents = await readFile(join(appRoot, 'AGENTS.md'), 'utf8');
      expect(appAgents).toContain("cd 'apps/docs site'");
      expect(appAgents).toContain('## Information architecture');
      expect(appAgents).toContain('## How agents should use these docs');
      expect(appAgents).not.toMatch(/\{\{[A-Z_]+\}\}/);
      expect(appAgents).not.toContain('\\"');
      expect(appAgents).toContain(
        framework === 'fumadocs' ? 'docs/**/meta.json' : 'MkDocs 1.6.1',
      );
      if (framework === 'mkdocs')
        expect(appAgents).not.toContain('fumadocs-mdx');
      const contributor = await readFile(
        join(appRoot, 'docs/contributing.md'),
        'utf8',
      );
      expect(contributor).toContain('`../AGENTS.md`');
      if (framework === 'fumadocs') {
        // Every figure fence is documented with a rendered example, so a new
        // fence cannot ship without contributing guidance.
        for (const fence of Object.keys(DOCS_FENCES)) {
          expect(contributor).toMatch(
            new RegExp(`=== "Rendered"\n\n {4}\`{3,4}${fence} `),
          );
        }
        expect(appAgents).toContain('## When you add a figure');
      } else {
        expect(contributor).toContain(
          'MkDocs renders them as plain code blocks',
        );
      }
      expect(
        await readFile(join(appRoot, 'docs/getting-started.md'), 'utf8'),
      ).not.toContain('pnpm install');
      expect(
        await readFile(join(appRoot, 'docs/contributing/index.md'), 'utf8'),
      ).toContain('(docs-toolchain.md)');
      const pkg = JSON.parse(
        await readFile(join(appRoot, 'package.json'), 'utf8'),
      );
      const script =
        pkg.scripts[framework === 'fumadocs' ? 'prebuild' : 'docs:build'];
      const bin = join(root, 'bin');
      await mkdir(bin);
      for (const [name, body] of Object.entries({
        oat: `exec ${cli} "$@"`,
        'fumadocs-mdx': 'exit 0',
        mkdocs: 'exit 0',
      })) {
        await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`);
        await chmod(join(bin, name), 0o755);
      }
      const runBuild = () =>
        execFileSync('bash', ['-c', script], {
          cwd: appRoot,
          env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
          encoding: 'utf8',
          stdio: 'pipe',
        });
      expect(() => runBuild()).not.toThrow();
      expect(
        (await checkDocs({ cwd: root, targetDir: 'apps/docs site' })).summary
          .errors,
      ).toBe(0);
      const source = await readFile(join(appRoot, 'docs/index.md'), 'utf8');
      await writeFile(
        join(appRoot, 'docs/index.md'),
        source.replace(/^description:.*$/m, ''),
      );
      expect(
        (await checkDocs({ cwd: root, targetDir: 'apps/docs site' })).findings,
      ).toContainEqual({
        ruleId: 'description',
        severity: 'error',
        path: 'index.md',
        line: 1,
        message: 'Frontmatter description is required and must be nonempty.',
      });
      expect(() => runBuild()).toThrow();
      await writeFile(join(appRoot, 'docs/index.md'), source);
      if (framework === 'fumadocs') {
        await writeFile(join(appRoot, 'docs/meta.json'), '{"pages":[]}');
      } else {
        const yaml = await readFile(join(appRoot, 'mkdocs.yml'), 'utf8');
        await writeFile(
          join(appRoot, 'mkdocs.yml'),
          yaml.replace('Getting Started:', 'Stale label:'),
        );
      }
      expect(() => runBuild()).toThrow();
    },
  );

  it(
    'runs the documented app-cwd navigation command for a quoted nested target',
    { timeout: 30_000 },
    async () => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(
        join(tmpdir(), 'oat-integration-nav-command-'),
      );
      createdRoots.push(root);
      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot: root,
        repoShape: 'nested-standalone',
        framework: 'fumadocs',
        appName: 'docs',
        siteName: 'Docs',
        targetDir: 'apps/docs "site',
        siteDescription: 'Documentation',
        lint: 'none',
        format: 'none',
      });
      await mkdir(join(root, '.oat'), { recursive: true });
      await writeFile(
        join(root, '.oat/config.json'),
        JSON.stringify({
          version: 1,
          documentation: { root: 'apps/docs "site', tooling: 'fumadocs' },
        }),
      );
      const contributing = await readFile(
        join(result.appRoot, 'docs/contributing/docs-toolchain.md'),
        'utf8',
      );
      const command = contributing.match(/^(oat docs nav sync[^\n]*)$/m)?.[1];
      const cd = contributing.match(/^cd (.+)$/m)?.[0];
      expect(cd).toBeDefined();
      expect(contributing).not.toContain('\\"');
      expect(
        execFileSync('bash', ['-c', `${cd} && pwd`], {
          cwd: root,
          encoding: 'utf8',
        }).trim(),
      ).toBe(await realpath(result.appRoot));
      const pkg = JSON.parse(
        await readFile(join(result.appRoot, 'package.json'), 'utf8'),
      );
      expect(pkg.scripts.prebuild).toContain('oat docs nav sync');
      expect(command).toBeDefined();
      const args = execFileSync('bash', ['-c', `printf "%s\\0" ${command}`], {
        cwd: root,
        encoding: 'utf8',
      })
        .split('\0')
        .filter(Boolean);
      await writeFile(
        join(result.appRoot, 'docs/meta.json'),
        JSON.stringify({ pages: [] }),
      );
      const capture = createLoggerCapture();
      const program = new Command()
        .name('oat')
        .exitOverride()
        .addCommand(
          createDocsNavSyncCommand({
            buildCommandContext: () => ({
              scope: 'project',
              dryRun: false,
              verbose: false,
              json: true,
              cwd: result.appRoot,
              home: root,
              interactive: false,
              logger: capture.logger,
            }),
          }),
        );
      const priorExitCode = process.exitCode;
      try {
        process.exitCode = undefined;
        await program.parseAsync(args.slice(3), { from: 'user' });
        expect(capture.jsonPayloads).toEqual([
          expect.objectContaining({ status: 'ok', framework: 'fumadocs' }),
        ]);
        expect(process.exitCode ?? 0).toBe(0);
        expect(
          JSON.parse(
            await readFile(join(result.appRoot, 'docs/meta.json'), 'utf8'),
          ).pages,
        ).toEqual(['index', 'getting-started', 'contributing']);
      } finally {
        process.exitCode = priorExitCode;
      }
    },
  );

  it.each([
    ['standalone root', '.', false, false],
    ['nested standalone', 'docs', false, false],
    ['workspace member', 'apps/docs', true, false],
    ['enclosing workspace', 'docs', true, true],
    ['enclosing workspace through alias', 'docs', true, true],
  ] as const)(
    'keeps serializer policy at the effective install root: %s',
    { timeout: 30_000 },
    async (_name, targetDir, workspace, nestedRepo) => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-install-root-'));
      createdRoots.push(root);
      const policy =
        'packages:\n  - apps/*\n  - nested/*\nonlyBuiltDependencies: [sharp]\noverrides:\n  mdast-util-to-markdown: 2.2.0\n  unrelated: 1.0.0\n';
      if (workspace) await writeFile(join(root, 'pnpm-workspace.yaml'), policy);
      let repoRoot = nestedRepo ? join(root, 'nested') : root;
      if (nestedRepo) await mkdir(repoRoot);
      if (_name.includes('alias')) {
        const aliasRoot = await mkdtemp(join(tmpdir(), 'oat-workspace-alias-'));
        createdRoots.push(aliasRoot);
        await symlink(repoRoot, join(aliasRoot, 'repo'));
        repoRoot = join(aliasRoot, 'repo');
      }
      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot,
        repoShape: workspace && !nestedRepo ? 'monorepo' : 'single-package',
        framework: 'fumadocs',
        appName: 'docs',
        siteName: 'Docs',
        targetDir,
        siteDescription: 'Documentation',
        lint: 'none',
        format: 'none',
        rootPatch: false,
      });
      const appPolicy = join(result.appRoot, 'pnpm-workspace.yaml');
      if (workspace) {
        await expect(readFile(appPolicy, 'utf8')).rejects.toThrow();
        expect(result.createdFiles).not.toContain('pnpm-workspace.yaml');
        expect(await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8')).toBe(
          policy,
        );
        expect(result.installationAdvice?.[0]).toContain('approve or manually');
      } else {
        expect(parseYaml(await readFile(appPolicy, 'utf8'))).toEqual({
          packages: [],
          overrides: { 'mdast-util-to-markdown': '2.1.2' },
        });
        expect(result.createdFiles).toContain('pnpm-workspace.yaml');
        expect(result.installationAdvice?.[0]).toContain(
          'Created app-install-root',
        );
      }
    },
  );

  it.each([
    ['nested-standalone', true],
    ['single-package', false],
  ] as const)(
    'uses the expected Turbopack root policy for %s',
    { timeout: 30_000 },
    async (repoShape, needsAppRoot) => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-integration-root-'));
      createdRoots.push(root);
      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot: root,
        repoShape,
        framework: 'fumadocs',
        appName: 'docs',
        siteName: 'Docs',
        targetDir: 'docs',
        siteDescription: 'Documentation',
        lint: 'none',
        format: 'none',
      });
      const nextConfig = await readFile(
        join(result.appRoot, 'next.config.js'),
        'utf8',
      );
      if (needsAppRoot) {
        expect(nextConfig).toContain("import { dirname } from 'node:path';");
        expect(nextConfig).toContain(
          "import { fileURLToPath } from 'node:url';",
        );
        expect(nextConfig).toContain(
          'turbopack: { root: dirname(fileURLToPath(import.meta.url)) }',
        );
      } else {
        expect(nextConfig).not.toContain('turbopack:');
        expect(nextConfig).not.toContain('node:path');
        expect(nextConfig).not.toContain('node:url');
      }
    },
  );

  it(
    'scaffolds a Fumadocs app from real templates with full token replacement',
    { timeout: 30_000 },
    async () => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-integration-fuma-'));
      createdRoots.push(root);
      await mkdir(join(root, 'apps'), { recursive: true });
      await writeFile(join(root, '.nvmrc'), '24.4.1\n', 'utf8');

      // Seed OAT package dirs so detectIsOatRepo returns true
      for (const pkg of [
        'cli',
        'docs-config',
        'docs-theme',
        'docs-transforms',
      ]) {
        const pkgDir = join(root, 'packages', pkg);
        await mkdir(pkgDir, { recursive: true });
        await writeFile(
          join(pkgDir, 'package.json'),
          JSON.stringify({
            name: `@open-agent-toolkit/${pkg}`,
            version: OAT_VERSION,
          }),
          'utf8',
        );
      }

      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot: root,
        repoShape: 'monorepo',
        framework: 'fumadocs',
        appName: 'test-docs',
        siteName: 'Test Docs',
        targetDir: 'apps/test-docs',
        siteDescription: 'Integration test documentation',
        lint: 'none',
        format: 'oxfmt',
      });

      // Verify expected files created
      expect(result.createdFiles).toContain('next.config.js');
      expect(result.createdFiles).toContain('source.config.ts');
      expect(result.createdFiles).toContain('tsconfig.json');
      expect(result.createdFiles).toContain('package.json');
      expect(result.createdFiles).toContain(join('lib', 'source.ts'));
      expect(result.createdFiles).toContain(join('app', 'layout.tsx'));
      expect(result.createdFiles).toContain(
        join('app', '[[...slug]]', 'page.tsx'),
      );
      expect(result.createdFiles).toContain(join('docs', 'index.md'));

      // Verify no unresolved template tokens in any file
      const allFiles = await collectFiles(result.appRoot);
      for (const file of allFiles) {
        const content = await readFile(file, 'utf8');
        const unresolvedTokens = content.match(/\{\{[A-Z_]+\}\}/g);
        expect(
          unresolvedTokens,
          `Unresolved tokens in ${file}: ${unresolvedTokens?.join(', ')}`,
        ).toBeNull();
      }

      // Verify next.config keeps only runtime docs-config options
      const nextConfig = await readFile(
        join(result.appRoot, 'next.config.js'),
        'utf8',
      );
      expect(nextConfig).toContain('export default createDocsConfig({');
      expect(nextConfig).toContain('...(basePath ? { basePath } : {}),');
      expect(nextConfig).not.toContain('turbopack:');
      expect(nextConfig).not.toContain('title:');
      expect(nextConfig).not.toContain('description:');
      expect(nextConfig).toContain('NEXT_PUBLIC_BASE_PATH');

      expect(
        await readFile(
          join(result.appRoot, 'docs/contributing/docs-toolchain.md'),
          'utf8',
        ),
      ).toContain('- Node.js 24.4.1');

      // Verify layout has Next metadata and branding
      const layout = await readFile(
        join(result.appRoot, 'app', 'layout.tsx'),
        'utf8',
      );
      expect(layout).toContain('export const metadata = {');
      expect(layout).toContain("title: 'Test Docs'");
      expect(layout).toContain("description: 'Integration test documentation'");
      expect(layout).toContain('Test Docs');
      expect(layout).toContain('Integration test documentation');
      // Search is wired via a custom static SearchDialog component (fumadocs
      // 16.10+ moved static search off DefaultSearchDialog); the layout no
      // longer carries the search api directly.
      expect(layout).toContain('SearchDialog');
      expect(layout).not.toContain('/api/search');

      const searchDialog = await readFile(
        join(result.appRoot, 'components', 'search.tsx'),
        'utf8',
      );
      expect(searchDialog).toContain("type: 'static'");
      expect(searchDialog).toContain('NEXT_PUBLIC_BASE_PATH');
      expect(searchDialog).toContain('/api/search');

      const page = await readFile(
        join(result.appRoot, 'app', '[[...slug]]', 'page.tsx'),
        'utf8',
      );
      expect(page).toContain('export async function generateMetadata');
      expect(page).toContain('title: page.data.title');
      expect(page).toContain('description: page.data.description');
      // docs-* figure fences render with no manual wiring.
      expect(page).toMatch(
        /import \{[^}]*\bwithDocsFigures\b[^}]*\} from '@open-agent-toolkit\/docs-theme';/,
      );
      expect(page.replace(/\s+/g, ' ')).toContain(
        'const mdxComponents = withDocsFigures({ ...defaultComponents, Mermaid, Tab, Tabs, img: ZoomImage, });',
      );
      expect(page).toContain('<MDX components={mdxComponents} />');

      const globalsCss = await readFile(
        join(result.appRoot, 'app', 'globals.css'),
        'utf8',
      );
      expect(globalsCss).toContain(
        "@import 'fumadocs-ui/css/preset.css';\n@import '@open-agent-toolkit/docs-theme/figures.css';\n",
      );
      expect(globalsCss).toContain(
        "@source '../node_modules/@open-agent-toolkit/docs-theme/dist/**/*.js';",
      );

      const tsconfig = JSON.parse(
        await readFile(join(result.appRoot, 'tsconfig.json'), 'utf8'),
      ) as {
        compilerOptions?: {
          baseUrl?: string;
          paths?: Record<string, string[]>;
        };
      };
      expect(tsconfig.compilerOptions?.baseUrl).toBe('.');
      expect(tsconfig.compilerOptions?.paths?.['@/*']).toEqual(['./*']);

      const docsIndex = await readFile(
        join(result.appRoot, 'docs', 'index.md'),
        'utf8',
      );
      expect(docsIndex).not.toContain(
        'AUTOGENERATED by `oat docs generate-index`',
      );
      expect(docsIndex).toContain("title: 'Test Docs'");
      expect(docsIndex).toContain(
        "description: 'Integration test documentation'",
      );
      expect(docsIndex).toContain('## Contents');
      expect(docsIndex).toContain('[Getting Started](getting-started.md)');

      const gettingStarted = await readFile(
        join(result.appRoot, 'docs', 'getting-started.md'),
        'utf8',
      );
      expect(gettingStarted).toContain(
        "description: 'Reach the first safe reader result with Test Docs.'",
      );
      expect(gettingStarted).not.toContain('pnpm install');
      const toolchain = await readFile(
        join(result.appRoot, 'docs/contributing/docs-toolchain.md'),
        'utf8',
      );
      expect(toolchain).toContain('pnpm install');
      expect(toolchain).toContain('pnpm dev');
      expect(toolchain).toContain('pnpm build');

      const contributing = await readFile(
        join(result.appRoot, 'docs', 'contributing.md'),
        'utf8',
      );
      expect(contributing).toContain(
        "description: 'Authoring contract, generated files, supported syntax and validation.'",
      );
      expect(contributing).toContain('`../AGENTS.md`');
      expect(contributing).toContain('formatting is enabled (oxfmt)');
      expect(contributing).toContain('lint is disabled');

      // Verify package.json is valid JSON with OAT workspace deps
      const packageJson = JSON.parse(
        await readFile(join(result.appRoot, 'package.json'), 'utf8'),
      ) as {
        name: string;
        description: string;
        packageManager?: string;
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      expect(packageJson.name).toBe('test-docs');
      expect(packageJson.description).toBe('Integration test documentation');
      expect(packageJson.packageManager).toMatch(/^pnpm@/);
      expect(packageJson.dependencies['@open-agent-toolkit/docs-config']).toBe(
        'workspace:*',
      );
      expect(packageJson.dependencies['@open-agent-toolkit/docs-theme']).toBe(
        'workspace:*',
      );
      expect(
        packageJson.dependencies['@open-agent-toolkit/docs-transforms'],
      ).toBe('workspace:*');
      expect(packageJson.devDependencies['@types/node']).toBe('^22.10.0');
      expect(packageJson.devDependencies['markdownlint-cli2']).toBeUndefined();
      expect(packageJson.devDependencies['prettier']).toBeUndefined();
      expect(packageJson.devDependencies['oxfmt']).toBeDefined();

      // Verify documentation config
      expect(result.documentationConfig.tooling).toBe('fumadocs');
      expect(result.documentationConfig.root).toBe('apps/test-docs');
    },
  );

  it(
    'scaffolds a Fumadocs app with versioned deps for consuming repos',
    { timeout: 30_000 },
    async () => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-integration-consuming-'));
      createdRoots.push(root);

      await writeFile(
        join(assetsRoot, 'public-package-versions.json'),
        JSON.stringify(
          {
            'docs-config': '2.0.0',
            'docs-theme': '2.1.0',
            'docs-transforms': '2.2.0',
          },
          null,
          2,
        ),
        'utf8',
      );

      // Seed a CLI package.json adjacent to assetsRoot to verify it is ignored
      // when bundled public package versions are available.
      await writeFile(
        join(dirname(assetsRoot), 'package.json'),
        JSON.stringify({ name: '@open-agent-toolkit/cli', version: '9.9.9' }),
        'utf8',
      );

      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot: root,
        repoShape: 'single-package',
        framework: 'fumadocs',
        appName: 'docs',
        siteName: 'Docs',
        targetDir: 'docs',
        siteDescription: 'Consuming repo docs',
        lint: 'none',
        format: 'none',
      });

      // Verify no unresolved template tokens
      const allFiles = await collectFiles(result.appRoot);
      for (const file of allFiles) {
        const content = await readFile(file, 'utf8');
        const unresolvedTokens = content.match(/\{\{[A-Z_]+\}\}/g);
        expect(
          unresolvedTokens,
          `Unresolved tokens in ${file}: ${unresolvedTokens?.join(', ')}`,
        ).toBeNull();
      }

      // Verify versioned deps (not workspace:*)
      const packageJson = JSON.parse(
        await readFile(join(result.appRoot, 'package.json'), 'utf8'),
      ) as {
        packageManager?: string;
        scripts: Record<string, string>;
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      expect(packageJson.packageManager).toMatch(/^pnpm@/);
      expect(packageJson.dependencies['@open-agent-toolkit/docs-config']).toBe(
        '^2.0.0',
      );
      expect(packageJson.dependencies['@open-agent-toolkit/docs-theme']).toBe(
        '^2.1.0',
      );
      expect(
        packageJson.dependencies['@open-agent-toolkit/docs-transforms'],
      ).toBe('^2.2.0');
      expect(packageJson.devDependencies['@types/node']).toBe('^22.10.0');
      expect(packageJson.devDependencies['@open-agent-toolkit/cli']).toBe(
        '^9.9.9',
      );

      // Verify oat CLI with app-relative paths — no || true suppression
      expect(packageJson.scripts['predev']).toBe(
        'fumadocs-mdx && oat docs generate-index --docs-dir docs --output index.md',
      );
      expect(packageJson.scripts['prebuild']).toBe(
        'oat docs check --target-dir . && oat docs nav sync --target-dir . --check && fumadocs-mdx && oat docs generate-index --docs-dir docs --output index.md',
      );
    },
  );

  it(
    'scaffolds an MkDocs app from real templates',
    { timeout: 30_000 },
    async () => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-integration-mkdocs-'));
      createdRoots.push(root);

      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot: root,
        repoShape: 'single-package',
        framework: 'mkdocs',
        appName: 'docs',
        siteName: 'Docs',
        targetDir: 'docs',
        siteDescription: '',
        lint: 'none',
        format: 'oxfmt',
      });

      expect(result.createdFiles).toContain('mkdocs.yml');
      expect(result.createdFiles).toContain('package.json');

      // Verify no unresolved tokens
      const allFiles = await collectFiles(result.appRoot);
      for (const file of allFiles) {
        const content = await readFile(file, 'utf8');
        const unresolvedTokens = content.match(/\{\{[A-Z_]+\}\}/g);
        expect(
          unresolvedTokens,
          `Unresolved tokens in ${file}: ${unresolvedTokens?.join(', ')}`,
        ).toBeNull();
      }

      expect(result.documentationConfig.tooling).toBe('mkdocs');
      // MkDocs renders docs-* fences as plain code: no figure wiring.
      for (const file of allFiles) {
        const content = await readFile(file, 'utf8');
        expect(content, file).not.toContain('withDocsFigures');
        expect(content, file).not.toContain('docs-theme/figures.css');
      }
      const packageJson = JSON.parse(
        await readFile(join(result.appRoot, 'package.json'), 'utf8'),
      ) as { packageManager?: string };
      expect(packageJson.packageManager).toMatch(/^pnpm@/);
    },
  );

  it(
    'scaffolds markdownlint-cli2 when requested',
    { timeout: 30_000 },
    async () => {
      assetsRoot = await bundleAssets();
      const root = await mkdtemp(join(tmpdir(), 'oat-integration-lint-'));
      createdRoots.push(root);

      const result = await scaffoldDocsApp({
        assetsRoot,
        repoRoot: root,
        repoShape: 'single-package',
        framework: 'fumadocs',
        appName: 'docs',
        siteName: 'Docs',
        targetDir: 'docs',
        siteDescription: '',
        lint: 'markdownlint-cli2',
        format: 'none',
      });

      const packageJson = JSON.parse(
        await readFile(join(result.appRoot, 'package.json'), 'utf8'),
      ) as {
        scripts: Record<string, string>;
        devDependencies: Record<string, string>;
      };

      expect(packageJson.scripts['docs:lint']).toBe(
        "markdownlint-cli2 'docs/**/*.md'",
      );
      expect(packageJson.devDependencies['markdownlint-cli2']).toBe('^0.13.0');

      const contributing = await readFile(
        join(result.appRoot, 'docs', 'contributing.md'),
        'utf8',
      );
      expect(contributing).toContain('lint is enabled (markdownlint-cli2)');
    },
  );
});

// These cases exercise the command with real config, scaffold and guidance writers.
describe('Markdown docs init public boundary', () => {
  const roots: string[] = [];
  const originalExit = process.exitCode;
  afterEach(async () => {
    await Promise.all(
      roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
    );
    process.exitCode = originalExit;
  });

  async function temporaryRepo(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'oat-markdown-init-'));
    roots.push(root);
    return root;
  }

  async function runMarkdown(
    root: string,
    args: string[] = [],
    dryRun = false,
    json = true,
  ) {
    const capture = createLoggerCapture();
    const command = createDocsInitCommand({
      buildCommandContext: (options: GlobalOptions): CommandContext => ({
        scope: 'project',
        cwd: root,
        home: root,
        interactive: false,
        dryRun: options.dryRun ?? false,
        json: options.json ?? false,
        verbose: false,
        logger: capture.logger,
      }),
      resolveAssetsRoot,
    });
    const program = new Command()
      .option('--json')
      .addCommand(new Command('docs').addCommand(command));
    process.exitCode = undefined;
    await program.parseAsync(
      [
        ...(json ? ['--json'] : []),
        'docs',
        'init',
        '--framework',
        'markdown',
        '--yes',
        ...(dryRun ? ['--dry-run'] : []),
        ...args,
      ],
      { from: 'user' },
    );
    return { ...capture, exit: process.exitCode };
  }

  // Protects complete dry-run/refusal nonmutation, including empty directories and
  // symlink identity; earlier framework cases do not inspect that whole boundary.
  async function snapshotTree(root: string): Promise<Record<string, string>> {
    const snapshot: Record<string, string> = {};
    async function scan(directory: string, prefix = ''): Promise<void> {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          snapshot[`${path}/`] = 'directory';
          await scan(join(directory, entry.name), path);
        } else if (entry.isSymbolicLink())
          snapshot[path] =
            `symlink:${await readlink(join(directory, entry.name))}`;
        else
          snapshot[path] = (
            await readFile(join(directory, entry.name))
          ).toString('base64');
      }
    }
    await scan(root);
    return snapshot;
  }

  it('defaults blank Markdown metadata before writing authored pages', async () => {
    const cases = [
      { args: ['--site-name', ''], title: 'Operator Handbook' },
      { args: ['--site-name', ' \t '], title: 'Operator Handbook' },
      {
        args: ['--site-name', 'Operations Guide', '--description', ' \t '],
        title: 'Operations Guide',
      },
      {
        args: [
          '--site-name',
          ' Operators: "Service" ',
          '--description',
          ' Runtime ownership and escalation ',
        ],
        title: ' Operators: "Service" ',
        description: ' Runtime ownership and escalation ',
      },
      { args: [], title: 'Operator Handbook' },
      {
        args: ['--site-name', 'Operations Guide', '--description', ''],
        title: 'Operations Guide',
      },
      { args: [], title: 'Documentation', repoName: '___' },
    ];
    for (const fixture of cases) {
      const parent = await temporaryRepo();
      const root = join(parent, fixture.repoName ?? 'operator-handbook');
      await mkdir(join(root, '.oat'), { recursive: true });
      await writeFile(
        join(root, 'package.json'),
        '{"name":"service","scripts":{"build":"existing-build"}}\n',
      );
      await writeFile(
        join(root, '.oat/config.json'),
        '{"version":1,"documentation":{"excludes":["drafts/**"]},"worktrees":{"root":"custom-worktrees"}}\n',
      );
      const before = await snapshotTree(root);
      const preview = await runMarkdown(root, fixture.args, true);
      expect(preview.exit ?? 0).toBe(0);
      expect(await snapshotTree(root)).toEqual(before);
      const result = await runMarkdown(root, fixture.args);
      expect(result.exit ?? 0).toBe(0);
      expect(result.jsonPayloads[0]).toMatchObject({ status: 'ok' });
      const index = await readFile(join(root, 'docs/index.md'), 'utf8');
      const frontmatter = index.match(/^---\n([\s\S]*?)\n---/)?.[1];
      expect(frontmatter).toBeDefined();
      const metadata = parseYaml(frontmatter!) as {
        title: string;
        description: string;
      };
      expect(metadata.title).toBe(fixture.title);
      expect(metadata.description).toBe(
        fixture.description ??
          (fixture.repoName === '___'
            ? 'Documentation for ___.'
            : 'Documentation for operator-handbook.'),
      );
      expect((await snapshotTree(root))['package.json']).toBe(
        before['package.json'],
      );
      expect(
        JSON.parse(await readFile(join(root, '.oat/config.json'), 'utf8')),
      ).toMatchObject({
        documentation: {
          tooling: 'markdown',
          root: 'docs',
          index: 'docs/index.md',
          excludes: ['drafts/**'],
        },
        worktrees: { root: 'custom-worktrees' },
      });
    }
  });

  it.each(['docs', 'handbook/team'])(
    'creates authored docs at %s without changing app/package files',
    async (target) => {
      const root = await temporaryRepo();
      const packageBytes =
        '{"name":"service","scripts":{"build":"turbo run build"}}\n';
      const turboBytes = '{"tasks":{"build":{"dependsOn":["^build"]}}}\n';
      await writeFile(join(root, 'package.json'), packageBytes);
      await writeFile(join(root, 'turbo.json'), turboBytes);
      await writeFile(
        join(root, 'pnpm-workspace.yaml'),
        'packages:\n  - packages/*\n',
      );
      await mkdir(join(root, '.oat'));
      await writeFile(
        join(root, '.oat', 'config.json'),
        '{"version":1,"documentation":{"excludes":["drafts/**"],"requireForProjectCompletion":true}}\n',
      );
      const result = await runMarkdown(root, [
        '--target-dir',
        target,
        '--site-name',
        'Operators\' Handbook: "Service"',
        '--description',
        'Runtime: operations and ownership',
        '--app-name',
        'ignored-app',
        '--no-root-patch',
        '--lint',
        'markdownlint-cli2',
        '--format',
        'oxfmt',
      ]);
      expect(result.exit).toBe(0);
      expect(result.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        targetDir: target,
        createdFiles: ['index.md', 'contributing.md'],
        inapplicableOptions: ['--app-name', '--no-root-patch'],
      });
      expect(await readdir(join(root, target))).toEqual([
        'contributing.md',
        'index.md',
      ]);
      const index = await readFile(join(root, target, 'index.md'), 'utf8');
      expect(parseYaml(index.split('---')[1]!)).toMatchObject({
        title: 'Operators\' Handbook: "Service"',
        description: 'Runtime: operations and ownership',
      });
      expect(index).toContain('[Contributing](contributing.md)');
      const guidance = await readFile(join(root, 'AGENTS.md'), 'utf8');
      expect(guidance).toContain(`**Authored index:** \`${target}/index.md\``);
      expect(guidance).toContain(
        `**Contributing:** \`${target}/contributing.md\``,
      );
      expect(guidance).not.toContain(`${target}/docs/index.md`);
      const config = JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      );
      expect(config.documentation).toEqual({
        root: target,
        tooling: 'markdown',
        index: `${target}/index.md`,
        excludes: ['drafts/**'],
        requireForProjectCompletion: true,
      });
      expect(await readFile(join(root, 'package.json'), 'utf8')).toBe(
        packageBytes,
      );
      expect(await readFile(join(root, 'turbo.json'), 'utf8')).toBe(turboBytes);
    },
  );

  it('defaults to literal docs even in a monorepo and emits file-level next steps', async () => {
    const root = await temporaryRepo();
    await writeFile(
      join(root, 'pnpm-workspace.yaml'),
      'packages:\n  - packages/*\n',
    );
    const result = await runMarkdown(root, [], false, false);
    expect(result.exit).toBe(0);
    expect(await readdir(join(root, 'docs'))).toEqual([
      'contributing.md',
      'index.md',
    ]);
    expect(result.info.join('\n')).toContain('Read docs/index.md');
    expect(result.info.join('\n')).not.toContain('pnpm install');
    expect(result.info.join('\n')).not.toContain('pnpm build');
  });

  it.each(['.', '../escaped'])(
    'refuses unsafe target %s before writes',
    async (target) => {
      const root = await temporaryRepo();
      await writeFile(join(root, 'README.md'), '# Existing service\n');
      const result = await runMarkdown(root, ['--target-dir', target]);
      expect(result.exit).toBe(1);
      expect(result.jsonPayloads[0]).toMatchObject({ status: 'error' });
      expect(await readdir(root)).toEqual(['README.md']);
    },
  );

  it('refuses an escaping symlink ancestor before creating a child', async () => {
    const root = await temporaryRepo();
    const outside = await temporaryRepo();
    await symlink(outside, join(root, 'alias'));
    const result = await runMarkdown(root, ['--target-dir', 'alias/docs']);
    expect(result.exit).toBe(1);
    expect(await readdir(root)).toEqual(['alias']);
    expect(await readdir(outside)).toEqual([]);
  });

  it('refuses populated content with --yes and preserves meaningful docs and instructions', async () => {
    const root = await temporaryRepo();
    await mkdir(join(root, 'docs'));
    const index = '# Operator handbook\n\nKeep escalation ownership here.\n';
    const agents =
      '# Local guidance\n\nConsult the team before changing runbooks.\n';
    await writeFile(join(root, 'docs', 'index.md'), index);
    await writeFile(join(root, 'AGENTS.md'), agents);
    const result = await runMarkdown(root);
    expect(result.exit).toBe(1);
    expect(result.jsonPayloads[0]).toMatchObject({
      status: 'error',
      message: expect.stringContaining('Use --adopt'),
    });
    expect(await readFile(join(root, 'docs', 'index.md'), 'utf8')).toBe(index);
    expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).toBe(agents);
    expect(await readdir(root)).toEqual(['AGENTS.md', 'docs']);
    expect(await readdir(join(root, 'docs'))).toEqual(['index.md']);
  });

  it('keeps explicitly authorized framework initialization over configured Markdown', async () => {
    const root = await temporaryRepo();
    await mkdir(join(root, '.oat'));
    await mkdir(join(root, 'docs'));
    const index =
      '# Existing handbook\n\nRetain the incident response context.\n';
    await writeFile(join(root, 'docs', 'index.md'), index);
    await writeFile(
      join(root, '.oat', 'config.json'),
      '{"version":1,"documentation":{"tooling":"markdown","root":"docs","index":"docs/index.md"}}',
    );
    const result = await runMarkdown(root, [
      '--framework',
      'fumadocs',
      '--target-dir',
      'site',
    ]);
    expect(result.exit).toBe(0);
    expect(result.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      framework: 'fumadocs',
    });
    const config = JSON.parse(
      await readFile(join(root, '.oat', 'config.json'), 'utf8'),
    );
    expect(config.documentation).toMatchObject({
      tooling: 'fumadocs',
      root: 'site',
      index: 'site/index.md',
    });
    expect(await readFile(join(root, 'docs', 'index.md'), 'utf8')).toBe(index);
    expect(
      await readFile(join(root, 'site', 'next.config.js'), 'utf8'),
    ).toContain('createDocsConfig');
  });

  it('rejects --adopt for app frameworks before writes', async () => {
    const root = await temporaryRepo();
    const result = await runMarkdown(root, [
      '--framework',
      'mkdocs',
      '--adopt',
    ]);
    expect(result.exit).toBe(1);
    expect(result.jsonPayloads[0]).toMatchObject({
      status: 'error',
      message: '--adopt applies only to --framework markdown.',
    });
    expect(await readdir(root)).toEqual([]);
  });

  it.each([
    { tooling: 'fumadocs', root: 'apps/docs', index: 'apps/docs/index.md' },
    { tooling: 'custom-engine', root: 'docs' },
    { tooling: 'markdown', root: 'handbook', index: 'handbook/index.md' },
    { tooling: 'markdown', root: 'docs', index: 'docs/other.md' },
  ])(
    'refuses incompatible declared config %j before writes',
    async (documentation) => {
      const root = await temporaryRepo();
      await mkdir(join(root, '.oat'));
      const bytes = JSON.stringify({ version: 1, documentation });
      await writeFile(join(root, '.oat', 'config.json'), bytes);
      const result = await runMarkdown(root);
      expect(result.exit).toBe(1);
      expect(result.jsonPayloads[0]).toMatchObject({
        status: 'error',
        message: expect.stringContaining('incompatible'),
      });
      expect(await readFile(join(root, '.oat', 'config.json'), 'utf8')).toBe(
        bytes,
      );
      expect(await readdir(root)).toEqual(['.oat']);
    },
  );
  it('adopts populated docs additively, preserves authored/local bytes, and converges without duplicated guidance', async () => {
    const root = await temporaryRepo();
    await mkdir(join(root, 'docs'));
    const index =
      '---\ntitle: Operator handbook\ndescription: Escalation and deployment context.\n---\n\n# Operator handbook\n\nThe runtime team owns these runbooks.\n\n## Contents\n\n- [Deployment](deploy.md)\n';
    const page =
      '# Deployment\n\nOnly deploy reviewed releases; consult the on-call operator.\n';
    const local =
      '# Docs owners\n\nRetain our incident escalation audience and examples.\n';
    const guidance =
      '# Repository instructions\n\nKeep local team ownership.\n';
    await writeFile(join(root, 'docs', 'index.md'), index);
    await writeFile(join(root, 'docs', 'deploy.md'), page);
    await writeFile(join(root, 'docs', 'AGENTS.md'), local);
    await writeFile(join(root, 'AGENTS.md'), guidance);
    const initial = await snapshotTree(root);
    const preview = await runMarkdown(root, ['--adopt'], true);
    expect(preview.exit).toBe(0);
    expect(preview.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      dryRun: true,
      createdFiles: [],
      plannedFiles: ['contributing.md'],
      changes: { files: ['contributing.md'], config: true, guidance: true },
      guidance: { action: 'appended' },
    });
    expect(await snapshotTree(root)).toEqual(initial);
    const adopted = await runMarkdown(root, ['--adopt']);
    expect(adopted.exit).toBe(0);
    expect(await readFile(join(root, 'docs', 'index.md'), 'utf8')).toBe(index);
    expect(adopted.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      createdFiles: ['contributing.md'],
      preservedFiles: ['index.md'],
      configStatus: 'updated',
      auditAdvice: [expect.stringContaining('audit context')],
    });
    expect(await readFile(join(root, 'docs', 'deploy.md'), 'utf8')).toBe(page);
    expect(await readFile(join(root, 'docs', 'AGENTS.md'), 'utf8')).toBe(local);
    expect(
      (await readFile(join(root, 'AGENTS.md'), 'utf8')).startsWith(guidance),
    ).toBe(true);
    const after = await snapshotTree(root);
    const repeated = await runMarkdown(root, ['--adopt']);
    expect(repeated.exit).toBe(0);
    expect(repeated.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      createdFiles: [],
      configStatus: 'no-change',
      changes: { files: [], config: false, guidance: false },
      guidance: { action: 'no-change' },
    });
    expect(await snapshotTree(root)).toEqual(after);
    const converged = await runMarkdown(root, ['--adopt'], true);
    expect(converged.exit).toBe(0);
    expect(converged.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      dryRun: true,
      plannedFiles: [],
      changes: { files: [], config: false, guidance: false },
      guidance: { action: 'no-change' },
    });
    expect(await snapshotTree(root)).toEqual(after);
  });

  it('maps actual sibling pages and child indexes with excludes, leaves missing child indexes for audit', async () => {
    const root = await temporaryRepo();
    await mkdir(join(root, 'handbook', 'operations'), { recursive: true });
    await mkdir(join(root, 'handbook', 'no-index'));
    await mkdir(join(root, 'handbook', 'assets'));
    await mkdir(join(root, 'handbook', 'drafts'));
    await mkdir(join(root, '.oat'));
    await writeFile(
      join(root, '.oat', 'config.json'),
      '{"version":1,"worktrees":{"root":"custom-worktrees"},"documentation":{"excludes":["secret.md","drafts/"],"requireForProjectCompletion":true}}',
    );
    await writeFile(
      join(root, 'handbook', 'deploy.md'),
      '# Deployment\n\nReviewed deployment steps.\n',
    );
    await writeFile(join(root, 'handbook', 'secret.md'), '# Private draft\n');
    await writeFile(
      join(root, 'handbook', 'operations', 'index.md'),
      '# Operations\n\nOn-call ownership.\n',
    );
    await writeFile(
      join(root, 'handbook', 'no-index', 'incident.md'),
      '# Incident response\n',
    );
    await writeFile(join(root, 'handbook', 'assets', 'diagram.svg'), '<svg/>');
    await writeFile(
      join(root, 'handbook', 'drafts', 'index.md'),
      '# Unreviewed drafts\n',
    );
    const before = await snapshotTree(root);
    const preview = await runMarkdown(
      root,
      ['--adopt', '--target-dir', 'handbook'],
      true,
    );
    expect(preview.exit).toBe(0);
    expect(await snapshotTree(root)).toEqual(before);
    const result = await runMarkdown(root, [
      '--adopt',
      '--target-dir',
      'handbook',
    ]);
    expect(result.exit).toBe(0);
    const index = await readFile(join(root, 'handbook', 'index.md'), 'utf8');
    expect(index).toContain('[Deploy](deploy.md)');
    expect(index).toContain('[Operations](operations/index.md)');
    expect(index).toContain('[Contributing](contributing.md)');
    expect(index).not.toContain('secret.md');
    expect(index).not.toContain('drafts/index.md');
    expect(index).not.toContain('no-index/index.md');
    expect(index).not.toContain('assets/index.md');
    expect(result.jsonPayloads[0]).toMatchObject({
      auditAdvice: expect.arrayContaining([
        expect.stringContaining('no-index/'),
      ]),
    });
    expect(await readdir(join(root, 'handbook', 'no-index'))).toEqual([
      'incident.md',
    ]);
    const config = JSON.parse(
      await readFile(join(root, '.oat', 'config.json'), 'utf8'),
    );
    expect(config.worktrees.root).toBe('custom-worktrees');
    expect(config.documentation.excludes).toEqual(['secret.md', 'drafts/']);
    expect(config.documentation.requireForProjectCompletion).toBe(true);
  });

  it('preserves inaccessible optional directories while adopting readable siblings', async (context) => {
    const root = await temporaryRepo();
    const blocked = join(root, 'docs', 'optional', 'blocked');
    const files = new Map([
      ['optional/blocked/keep.md', '# Uninspected authored bytes\n'],
      ['ordinary/index.md', '# Readable sibling index\n'],
      ['guide.md', '# Readable root guide\n'],
    ]);
    for (const [path, content] of files) {
      await mkdir(dirname(join(root, 'docs', path)), { recursive: true });
      await writeFile(join(root, 'docs', path), content);
    }
    const before = await snapshotTree(root);
    await chmod(blocked, 0);
    try {
      let permissionsEnforced = false;
      try {
        await readdir(blocked);
      } catch (error) {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'EACCES'
        )
          permissionsEnforced = true;
        else throw error;
      }
      if (!permissionsEnforced)
        context.skip(
          true,
          'This runtime cannot enforce directory EACCES with chmod.',
        );
      const preview = await runMarkdown(root, ['--adopt'], true);
      expect(preview.exit).toBe(0);
      const expectedAdvice =
        'optional/blocked/ could not be inspected due to permissions; it was preserved. Run oat-docs-analyze for repair recommendations.';
      const advice = (preview.jsonPayloads[0] as { auditAdvice: string[] })
        .auditAdvice;
      expect(advice).toContain(expectedAdvice);
      expect(advice.some((entry) => entry.includes('has Markdown'))).toBe(
        false,
      );
      await chmod(blocked, 0o755);
      expect(await snapshotTree(root)).toEqual(before);
      await chmod(blocked, 0);
      const adopted = await runMarkdown(root, ['--adopt']);
      expect(adopted.exit).toBe(0);
      expect(
        (adopted.jsonPayloads[0] as { auditAdvice: string[] }).auditAdvice,
      ).toContain(expectedAdvice);
      const indexPath = join(root, 'docs', 'index.md');
      const index = await readFile(indexPath, 'utf8');
      const destinations = [...index.matchAll(/^- \[.*\]\(([^)]*)\)$/gm)].map(
        (match) => match[1]!,
      );
      expect(destinations.sort()).toEqual([
        'contributing.md',
        'guide.md',
        'ordinary/index.md',
      ]);
      for (const destination of destinations)
        await readFile(
          fileURLToPath(new URL(destination, pathToFileURL(indexPath))),
        );
      await chmod(blocked, 0o755);
      const after = await snapshotTree(root);
      for (const [path, bytes] of Object.entries(before))
        expect(after[path], path).toBe(bytes);
      await chmod(blocked, 0);
      expect((await runMarkdown(root, ['--adopt'])).exit).toBe(0);
      await chmod(blocked, 0o755);
      expect(await snapshotTree(root)).toEqual(after);
      for (const [path, content] of files)
        expect(await readFile(join(root, 'docs', path), 'utf8')).toBe(content);
    } finally {
      await chmod(blocked, 0o755);
    }
  });

  it('audits authored Markdown while exempting recursive instruction-only content', async () => {
    const root = await temporaryRepo();
    const files = new Map([
      ['AGENTS.md', '# Docs local ownership\n'],
      ['CLAUDE.md', '# Docs provider instructions\n'],
      ['guide.md', '# Direct authored guide\n'],
      ['instructions/AGENTS.md', '# Child ownership\n'],
      ['instructions/deep/CLAUDE.md', '# Nested provider instructions\n'],
      ['instructions/deep/diagram.svg', '<svg/>'],
      ['direct/guide.md', '# Direct child authored guide\n'],
      ['nested/deep/guide.md', '# Nested child authored guide\n'],
      ['excluded/guide.md', '# Excluded authored draft\n'],
    ]);
    for (const [path, content] of files) {
      await mkdir(dirname(join(root, 'docs', path)), { recursive: true });
      await writeFile(join(root, 'docs', path), content);
    }
    await mkdir(join(root, '.oat'));
    await writeFile(
      join(root, '.oat', 'config.json'),
      JSON.stringify({
        version: 1,
        documentation: { excludes: ['excluded/guide.md'] },
      }),
    );
    const before = await snapshotTree(root);
    const expectedAdvice = ['direct', 'nested'].map(
      (child) =>
        `${child}/ has Markdown but no authored index.md; run oat-docs-analyze for repair recommendations.`,
    );
    const preview = await runMarkdown(root, ['--adopt'], true);
    expect(preview.exit).toBe(0);
    expect(
      (preview.jsonPayloads[0] as { auditAdvice: string[] }).auditAdvice.filter(
        (advice) => advice.includes('has Markdown'),
      ),
    ).toEqual(expectedAdvice);
    expect(await snapshotTree(root)).toEqual(before);
    const adopted = await runMarkdown(root, ['--adopt']);
    expect(adopted.exit).toBe(0);
    expect(
      (adopted.jsonPayloads[0] as { auditAdvice: string[] }).auditAdvice.filter(
        (advice) => advice.includes('has Markdown'),
      ),
    ).toEqual(expectedAdvice);
    const indexPath = join(root, 'docs', 'index.md');
    const index = await readFile(indexPath, 'utf8');
    const destinations = [...index.matchAll(/^- \[.*\]\(([^)]*)\)$/gm)].map(
      (match) => match[1]!,
    );
    expect(destinations.sort()).toEqual(['contributing.md', 'guide.md']);
    for (const destination of destinations)
      await readFile(
        fileURLToPath(new URL(destination, pathToFileURL(indexPath))),
      );
    for (const [path, content] of files)
      expect(await readFile(join(root, 'docs', path), 'utf8')).toBe(content);
    const config = JSON.parse(
      await readFile(join(root, '.oat', 'config.json'), 'utf8'),
    );
    expect(config.documentation.excludes).toEqual(['excluded/guide.md']);
    const after = await snapshotTree(root);
    expect((await runMarkdown(root, ['--adopt'])).exit).toBe(0);
    expect(await snapshotTree(root)).toEqual(after);
  });

  it('renders external Markdown template values literally during adoption', async () => {
    const cases = [
      { value: '$&', href: 'guide-%24%26.md' },
      { value: "$'", href: "guide-%24'.md" },
      { value: '$`', href: 'guide-%24%60.md' },
      { value: '$$', href: 'guide-%24%24.md' },
      {
        value: '{{CONTENTS}}-{{REPO_NAME}}',
        href: 'guide-%7B%7BCONTENTS%7D%7D-%7B%7BREPO_NAME%7D%7D.md',
        label: 'Guide {{CONTENTS}} {{REPO NAME}}',
      },
      { value: 'ordinary', href: 'guide-ordinary.md', label: 'Guide Ordinary' },
    ];
    for (const fixture of cases) {
      const parent = await temporaryRepo();
      const repoName = `repo-${fixture.value}`;
      const root = join(parent, repoName);
      await mkdir(join(root, 'docs'), { recursive: true });
      const filename = `guide-${fixture.value}.md`;
      const page = '# Preserved guidance\n';
      await writeFile(join(root, 'docs', filename), page);
      const title = `Operators ${fixture.value}`;
      const description = `Ownership ${fixture.value}`;
      const args = [
        '--adopt',
        '--site-name',
        title,
        '--description',
        description,
      ];
      const before = await snapshotTree(root);
      const preview = await runMarkdown(root, args, true);
      expect(preview.exit ?? 0).toBe(0);
      expect(await snapshotTree(root)).toEqual(before);
      const result = await runMarkdown(root, args);
      expect(result.exit ?? 0).toBe(0);
      expect(result.jsonPayloads[0]).toMatchObject({ status: 'ok' });
      const indexPath = join(root, 'docs', 'index.md');
      const index = await readFile(indexPath, 'utf8');
      const metadata = parseYaml(index.match(/^---\n([\s\S]*?)\n---/)![1]!);
      expect(metadata).toMatchObject({ title, description });
      expect(index).toContain(`**${repoName}**`);
      expect(index.match(/^## Contents$/gm)).toHaveLength(1);
      const contents = index.split('\n## Contents\n\n')[1]!.trim();
      expect(contents).toBe(
        `- [${fixture.label ?? `Guide ${fixture.value}`}](${fixture.href})\n- [Contributing](contributing.md)`,
      );
      const destinations = [
        ...contents.matchAll(/^- \[.*\]\(([^)]*)\)$/gm),
      ].map((match) => match[1]!);
      expect(destinations).toEqual([fixture.href, 'contributing.md']);
      for (const destination of destinations) {
        const uri = new URL(destination, pathToFileURL(indexPath));
        await readFile(fileURLToPath(uri), 'utf8');
      }
      expect(await readFile(join(root, 'docs', filename), 'utf8')).toBe(page);
      expect(
        await readFile(join(root, 'docs', 'contributing.md'), 'utf8'),
      ).toContain(`**${repoName}**`);
    }
  });

  it('adoption links resolve to authored filenames containing URI delimiters and parentheses', async () => {
    const root = await temporaryRepo();
    const originalFiles = new Map([
      [
        'release#owner.md',
        '# Release ownership\n\nThe runtime team approves each release.\n',
      ],
      [
        'faq?audience.md',
        '# Audience FAQ\n\nOperators and reviewers share these answers.\n',
      ],
      [
        'deploy(operator).md',
        '# Operator deployment\n\nUse the reviewed deployment checklist.\n',
      ],
      [
        'operations#on-call?(primary)/index.md',
        '# Primary on-call operations\n\nEscalation ownership and handoff context.\n',
      ],
      [
        'ordinary.md',
        '# Ordinary page\n\nThis normal relative link must remain usable.\n',
      ],
    ]);
    for (const [path, content] of originalFiles) {
      await mkdir(dirname(join(root, 'docs', path)), { recursive: true });
      await writeFile(join(root, 'docs', path), content);
    }
    const result = await runMarkdown(root, ['--adopt']);
    expect(result.exit).toBe(0);
    const indexPath = join(root, 'docs', 'index.md');
    const index = await readFile(indexPath, 'utf8');
    const destinations = [...index.matchAll(/^- \[.*\]\(([^)]*)\)$/gm)].map(
      (match) => match[1]!,
    );
    const actualPaths: string[] = [];
    for (const destination of destinations) {
      const uri = new URL(destination, pathToFileURL(indexPath));
      expect(uri.search, destination).toBe('');
      expect(uri.hash, destination).toBe('');
      const actualPath = fileURLToPath(uri);
      await readFile(actualPath);
      actualPaths.push(actualPath);
    }
    expect(actualPaths.sort()).toEqual(
      [...originalFiles.keys(), 'contributing.md']
        .map((path) => join(root, 'docs', path))
        .sort(),
    );
    expect(destinations).toContain('ordinary.md');
    expect(destinations).toContain(
      'operations%23on-call%3F%28primary%29/index.md',
    );
    for (const [path, content] of originalFiles)
      expect(await readFile(join(root, 'docs', path), 'utf8')).toBe(content);
  });

  it('adopts usable repository child aliases and preserves unusable optional indexes', async () => {
    const root = await temporaryRepo();
    const outside = await temporaryRepo();
    await writeFile(join(root, 'shared.md'), '# Shared authored index\n');
    await writeFile(
      join(outside, 'external.md'),
      '# External private content\n',
    );
    for (const child of [
      'alias',
      'ordinary',
      'dangling',
      'external',
      'nonfile',
    ])
      await mkdir(join(root, 'docs', child), { recursive: true });
    await symlink('../../shared.md', join(root, 'docs', 'alias', 'index.md'));
    await writeFile(
      join(root, 'docs', 'ordinary', 'index.md'),
      '# Ordinary index\n',
    );
    await symlink('missing.md', join(root, 'docs', 'dangling', 'index.md'));
    await symlink(
      join(outside, 'external.md'),
      join(root, 'docs', 'external', 'index.md'),
    );
    await mkdir(join(root, 'docs', 'nonfile', 'index.md'));
    await writeFile(
      join(root, 'docs', 'nonfile', 'index.md', 'keep.md'),
      '# Preserve directory content\n',
    );
    const before = await snapshotTree(root);
    const externalBefore = await snapshotTree(outside);
    const preview = await runMarkdown(root, ['--adopt'], true);
    expect(preview.exit).toBe(0);
    expect(preview.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      auditAdvice: expect.arrayContaining(
        ['dangling', 'external', 'nonfile'].map((child) =>
          expect.stringContaining(
            `${child}/index.md is not a usable in-repository file`,
          ),
        ),
      ),
    });
    expect(await snapshotTree(root)).toEqual(before);
    const adopted = await runMarkdown(root, ['--adopt']);
    expect(adopted.exit).toBe(0);
    const indexPath = join(root, 'docs', 'index.md');
    const index = await readFile(indexPath, 'utf8');
    const destinations = [...index.matchAll(/^- \[.*\]\(([^)]*)\)$/gm)].map(
      (match) => match[1]!,
    );
    expect(destinations.sort()).toEqual([
      'alias/index.md',
      'contributing.md',
      'ordinary/index.md',
    ]);
    expect(
      await readFile(
        fileURLToPath(new URL('alias/index.md', pathToFileURL(indexPath))),
        'utf8',
      ),
    ).toBe('# Shared authored index\n');
    const after = await snapshotTree(root);
    for (const [path, bytes] of Object.entries(before))
      expect(after[path], path).toBe(bytes);
    expect(await snapshotTree(outside)).toEqual(externalBefore);
    expect((await runMarkdown(root, ['--adopt'])).exit).toBe(0);
    expect(await snapshotTree(root)).toEqual(after);
  });

  it('adopts an existing empty directory and refuses unusable baseline entrypoints before writes', async () => {
    const root = await temporaryRepo();
    await mkdir(join(root, 'docs'));
    const adopted = await runMarkdown(root, ['--adopt']);
    expect(adopted.exit).toBe(0);
    expect(adopted.jsonPayloads[0]).toMatchObject({
      createdFiles: ['index.md', 'contributing.md'],
    });
    const invalid = await temporaryRepo();
    await mkdir(join(invalid, 'docs', 'index.md'), { recursive: true });
    await writeFile(
      join(invalid, 'docs', 'index.md', 'keep.md'),
      '# Existing entrypoint directory\n',
    );
    const before = await snapshotTree(invalid);
    const refusal = await runMarkdown(invalid, ['--adopt']);
    expect(refusal.exit).toBe(1);
    expect(refusal.jsonPayloads[0]).toMatchObject({
      status: 'error',
      message: expect.stringContaining('readable file'),
    });
    expect(await snapshotTree(invalid)).toEqual(before);
  });

  it.each(['', '---\ntitle: [broken\n---\n\n# Existing context\n'])(
    'preserves empty/malformed indexes and reports audit advice',
    async (index) => {
      const root = await temporaryRepo();
      await mkdir(join(root, 'docs'));
      await writeFile(join(root, 'docs', 'index.md'), index);
      const result = await runMarkdown(root, ['--adopt']);
      expect(result.exit).toBe(0);
      expect(await readFile(join(root, 'docs', 'index.md'), 'utf8')).toBe(
        index,
      );
      expect(result.jsonPayloads[0]).toMatchObject({
        createdFiles: ['contributing.md'],
        auditAdvice: expect.arrayContaining([
          expect.stringContaining('index.md'),
        ]),
      });
    },
  );

  it.each([false, true])(
    'dry-run plans empty target with adopt=%s and writes no directory/config/instructions',
    async (adopt) => {
      const root = await temporaryRepo();
      const before = await snapshotTree(root);
      const result = await runMarkdown(root, adopt ? ['--adopt'] : [], true);
      expect(result.exit).toBe(0);
      expect(await snapshotTree(root)).toEqual(before);
      expect(result.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        dryRun: true,
        createdFiles: [],
        plannedFiles: ['index.md', 'contributing.md'],
        guidance: { action: 'created' },
        changes: {
          files: ['index.md', 'contributing.md'],
          config: true,
          guidance: true,
        },
      });
    },
  );

  it.each(['manual-required', 'blocked'] as const)(
    'dry-run reports %s root guidance as partial/planned and preserves complete state',
    async (action) => {
      const root = await temporaryRepo();
      await mkdir(join(root, 'docs'));
      await writeFile(
        join(root, 'docs', 'runbook.md'),
        '# Runbook\n\nOperator escalation guidance.\n',
      );
      if (action === 'blocked') {
        await mkdir(join(root, 'AGENTS.md'));
        await writeFile(
          join(root, 'AGENTS.md', 'ownership.md'),
          'Keep this directory.\n',
        );
      } else
        await writeFile(
          join(root, 'AGENTS.md'),
          '# Local root guidance\n\n<!-- OAT docs -->\n## Documentation\n\nPreserve custom team docs routing.\n<!-- END OAT docs -->\n',
        );
      const before = await snapshotTree(root);
      const result = await runMarkdown(root, ['--adopt'], true);
      expect(result.exit).toBe(1);
      expect(result.jsonPayloads[0]).toMatchObject({
        status: 'partial',
        dryRun: true,
        createdFiles: [],
        plannedFiles: ['index.md', 'contributing.md'],
        scaffold: { status: 'planned' },
        guidance: { action },
      });
      expect(await snapshotTree(root)).toEqual(before);
      const human = await runMarkdown(root, ['--adopt'], true, false);
      expect(human.exit).toBe(1);
      expect(human.warn.join('\n')).toContain('Docs scaffold planned');
      expect(await snapshotTree(root)).toEqual(before);
    },
  );

  it('real adoption reports created scaffold separately from manual-required guidance', async () => {
    const root = await temporaryRepo();
    const guidance =
      '<!-- OAT docs -->\n## Documentation\n\nUse the private handbook.\n<!-- END OAT docs -->\n';
    await writeFile(join(root, 'AGENTS.md'), guidance);
    const result = await runMarkdown(root, ['--adopt']);
    expect(result.exit).toBe(1);
    expect(result.jsonPayloads[0]).toMatchObject({
      status: 'partial',
      dryRun: false,
      createdFiles: ['index.md', 'contributing.md'],
      configStatus: 'updated',
      scaffold: { status: 'complete' },
      guidance: { action: 'manual-required' },
    });
    expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).toBe(guidance);
    expect(await readdir(join(root, 'docs'))).toEqual([
      'contributing.md',
      'index.md',
    ]);
  });

  it.each([false, true])(
    'refuses incompatible config during adoption dryRun=%s without mutation',
    async (dryRun) => {
      const root = await temporaryRepo();
      await mkdir(join(root, 'docs'));
      await mkdir(join(root, '.oat'));
      await writeFile(
        join(root, 'docs', 'deploy.md'),
        '# Deployment ownership\n',
      );
      await writeFile(
        join(root, '.oat', 'config.json'),
        '{"version":1,"documentation":{"tooling":"mkdocs","root":"docs","index":"docs/mkdocs.yml"}}',
      );
      const before = await snapshotTree(root);
      const result = await runMarkdown(root, ['--adopt'], dryRun);
      expect(result.exit).toBe(1);
      expect(result.jsonPayloads[0]).toMatchObject({
        status: 'error',
        message: expect.stringContaining('incompatible'),
      });
      expect(await snapshotTree(root)).toEqual(before);
    },
  );

  it('refuses escaping baseline symlinks before adopting or persisting config', async () => {
    const root = await temporaryRepo();
    const outside = await temporaryRepo();
    await mkdir(join(root, 'docs'));
    await writeFile(join(outside, 'index.md'), '# External owner\n');
    await symlink(join(outside, 'index.md'), join(root, 'docs', 'index.md'));
    const before = await snapshotTree(root);
    const result = await runMarkdown(root, ['--adopt']);
    expect(result.exit).toBe(1);
    expect(result.jsonPayloads[0]).toMatchObject({
      status: 'error',
      message: expect.stringContaining('outside scope root'),
    });
    expect(await snapshotTree(root)).toEqual(before);
    expect(await readFile(join(outside, 'index.md'), 'utf8')).toBe(
      '# External owner\n',
    );
  });

  it.skipIf(process.getuid?.() === 0)(
    'reports actual partial state when config persistence fails after scaffold',
    async () => {
      const root = await temporaryRepo();
      await mkdir(join(root, '.oat'));
      const config = '{"version":1,"documentation":{"excludes":["drafts/"]}}\n';
      await writeFile(join(root, '.oat', 'config.json'), config);
      await chmod(join(root, '.oat'), 0o555);
      try {
        const result = await runMarkdown(root);
        expect(result.exit).toBe(1);
        expect(result.jsonPayloads[0]).toMatchObject({
          status: 'partial',
          createdFiles: ['index.md', 'contributing.md'],
          configStatus: 'failed',
          failure: { stage: 'config' },
          scaffold: { status: 'complete' },
          guidance: { action: 'not-attempted' },
        });
        expect(await readFile(join(root, '.oat', 'config.json'), 'utf8')).toBe(
          config,
        );
        expect(await readdir(join(root, 'docs'))).toEqual([
          'contributing.md',
          'index.md',
        ]);
        expect(await readdir(root)).toEqual(['.oat', 'docs']);
      } finally {
        await chmod(join(root, '.oat'), 0o755);
      }
      const retry = await runMarkdown(root, ['--adopt']);
      expect(retry.exit).toBe(0);
      expect(retry.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        createdFiles: [],
        configStatus: 'updated',
      });
    },
  );
});
