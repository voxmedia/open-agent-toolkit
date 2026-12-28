// Checks the release tag typed into a manual run of release.yml and passes it
// on as the `release_tag` output. Runs before any install, so it uses only
// Node built-ins and is started with plain `node`.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const RELEASE_TAG_PATTERN = /^v\d+\.\d+\.\d+$/;

function resolveTag(): string {
  const tag = process.env.RELEASE_TAG ?? '';
  if (!RELEASE_TAG_PATTERN.test(tag)) {
    throw new Error(
      `Release tag must look like v1.2.3, got ${JSON.stringify(tag)}`,
    );
  }

  const lookup = spawnSync(
    'git',
    ['show-ref', '--verify', '--quiet', `refs/tags/${tag}`],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
  if (lookup.error) throw lookup.error;
  if (lookup.status === 1) {
    throw new Error(`Release tag does not exist: ${tag}`);
  }
  if (lookup.status !== 0) {
    throw new Error(
      `Could not look up release tag ${tag}: git show-ref failed (${lookup.signal ?? lookup.status})`,
    );
  }

  return tag;
}

try {
  const tag = resolveTag();
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) throw new Error('GITHUB_OUTPUT is not set');
  appendFileSync(outputPath, `release_tag=${tag}\n`);
  console.log(`Using existing release tag ${tag}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
