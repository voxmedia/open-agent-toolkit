// Packs the public packages and publishes each version npm does not have yet.
//
//   node tools/release/workflow/publish-packages.ts --dry-run   pack and report
//   node tools/release/workflow/publish-packages.ts --publish   release.yml only
//
// Run it from the root of the source to publish. A rerun can publish a tag that
// is older than this file, so it uses only Node built-ins and imports nothing
// from the repository. Start it with plain `node`: `pnpm exec` and `pnpm run`
// would add their own npm settings to the environment `npm publish` sees.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Dependencies come before the packages that need them.
const PUBLISH_ORDER = [
  'control-plane',
  'docs-transforms',
  'docs-config',
  'docs-theme',
  'cli',
] as const;

function run(command: string, args: readonly string[]): void {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed (${result.signal ?? `exit ${result.status}`})`,
    );
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Asks npm whether a version exists. Only npm's own E404 answer means "not
 * published"; an outage, a refused request or an unreadable answer throws, so
 * it never leads to a publish attempt.
 */
function isPublished(name: string, version: string): boolean {
  const spec = `${name}@${version}`;
  const result = spawnSync('npm', ['view', spec, 'version', '--json'], {
    encoding: 'utf8',
  });
  if (result.error) throw result.error;

  const answer = parseJson(result.stdout);
  if (result.status === 0 && answer === version) return true;

  const code = (answer as { error?: { code?: unknown } } | null | undefined)
    ?.error?.code;
  if (result.status === 1 && code === 'E404') return false;

  process.stderr.write(result.stderr);
  const reason =
    typeof code === 'string'
      ? code
      : (result.signal ?? `unexpected answer, exit ${result.status}`);
  throw new Error(
    `Could not determine whether ${spec} is on npm (${reason}); stopping before it is published`,
  );
}

function readVersion(workspaceDir: string): string {
  const { version } = JSON.parse(
    readFileSync(join(workspaceDir, 'package.json'), 'utf8'),
  ) as { version?: unknown };
  if (typeof version !== 'string' || version === '') {
    throw new Error(`${workspaceDir}/package.json has no version`);
  }
  return version;
}

function processPackage(directory: string, publish: boolean): void {
  const name = `@open-agent-toolkit/${directory}`;
  const version = readVersion(join('packages', directory));
  const packDir = mkdtempSync(join(tmpdir(), 'oat-release-'));

  try {
    run('pnpm', ['--filter', name, 'pack', '--pack-destination', packDir]);
    const [tarball, ...others] = readdirSync(packDir).filter((file) =>
      file.endsWith('.tgz'),
    );
    if (!tarball || others.length > 0) {
      throw new Error(`Expected pnpm pack to write one tarball for ${name}`);
    }

    const published = isPublished(name, version);
    if (!publish) {
      console.log(
        published
          ? `Tarball ready for ${name}@${version}; version already exists on npm.`
          : `Tarball ready for unpublished version ${name}@${version}: ${tarball}`,
      );
    } else if (published) {
      console.log(
        `Skipping ${name}@${version}; version already exists on npm.`,
      );
    } else {
      run('npm', ['publish', '--access', 'public', join(packDir, tarball)]);
    }
  } finally {
    rmSync(packDir, { recursive: true, force: true });
  }
}

try {
  const [mode, ...extra] = process.argv.slice(2);
  if ((mode !== '--dry-run' && mode !== '--publish') || extra.length > 0) {
    throw new Error('Usage: publish-packages.ts --dry-run | --publish');
  }
  for (const directory of PUBLISH_ORDER) {
    processPackage(directory, mode === '--publish');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
