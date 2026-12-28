import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The scripts run as release.yml runs them: plain `node`, no loader.
const SCRIPTS = fileURLToPath(
  new URL('../../../../tools/release/workflow/', import.meta.url),
);

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oat-release-scripts-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function runScript(file: string, args: string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [join(SCRIPTS, file), ...args], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
}

describe('resolve-tag', () => {
  function resolveTag(tag: string) {
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: root,
        env: { PATH: process.env.PATH, HOME: root },
      });
    git('init', '-q');
    git(
      ...['-c', 'user.name=Test', '-c', 'user.email=test@example.org'],
      ...['commit', '-q', '--allow-empty', '-m', 'fixture'],
    );
    git('tag', 'v1.2.3');

    const output = join(root, 'output');
    writeFileSync(output, '');
    const result = runScript('resolve-tag.ts', [], {
      PATH: process.env.PATH,
      HOME: root,
      GITHUB_OUTPUT: output,
      RELEASE_TAG: tag,
    });
    return { ...result, output: readFileSync(output, 'utf8') };
  }

  it('passes an existing tag on as the release_tag output', () => {
    const result = resolveTag('v1.2.3');

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.output).toBe('release_tag=v1.2.3\n');
  });

  it.each([
    ['an empty value', '', 'must look like v1.2.3'],
    ['a missing v prefix', '1.2.3', 'must look like v1.2.3'],
    ['shell syntax', 'v1.2.3"; touch pwned; "', 'must look like v1.2.3'],
    ['a second output line', 'v1.2.3\nother=x', 'must look like v1.2.3'],
    ['a revision expression', 'v1.2.3^', 'must look like v1.2.3'],
    ['a tag that does not exist', 'v1.2.4', 'does not exist: v1.2.4'],
  ])('rejects %s without writing an output', (_label, tag, message) => {
    const result = resolveTag(tag);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(result.output).toBe('');
    expect(readdirSync(root)).not.toContain('pwned');
  });
});

interface NpmAnswer {
  status: number;
  stdout: string;
}

// Shapes captured from `npm view <spec> version --json` with npm 11.21.3, the
// version the publish job runs: E404 from registry.npmjs.org for a version that
// does not exist, the other codes from a loopback server and a closed port.
// Summaries are shortened.
const npmError = (code: string, summary: string): NpmAnswer => ({
  status: 1,
  stdout: JSON.stringify({ error: { code, summary, detail: '' } }, null, 2),
});
const MISSING = npmError('E404', 'No match found for version 1.2.3');
const EXISTS: NpmAnswer = { status: 0, stdout: '"1.2.3"\n' };

describe('publish-packages', () => {
  const ORDER = [
    'control-plane',
    'docs-transforms',
    'docs-config',
    'docs-theme',
    'cli',
  ];

  // PATH holds only these stand-ins, so no real npm or pnpm can be reached.
  const STUB = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const tool = path.basename(process.argv[1]);
const args = process.argv.slice(2);
fs.appendFileSync('calls', tool + ' ' + args.join(' ') + '\\n');
if (tool === 'pnpm') {
  const [, name, , , destination] = args;
  if (process.env.PACK !== 'empty') {
    fs.writeFileSync(path.join(destination, path.basename(name) + '.tgz'), '');
  }
} else if (args[0] === 'view') {
  const answers = JSON.parse(process.env.ANSWERS);
  const answer = answers[args[1]] ?? answers.default;
  process.stdout.write(answer.stdout);
  process.exitCode = answer.status;
} else {
  process.exitCode = Number(process.env.PUBLISH_STATUS ?? 0);
}
`;

  function publish(
    mode: string[],
    answers: Record<string, NpmAnswer>,
    env: Record<string, string> = {},
  ) {
    const bin = join(root, 'bin');
    const temp = join(root, 'tmp');
    mkdirSync(bin);
    mkdirSync(temp);
    for (const tool of ['npm', 'pnpm']) {
      writeFileSync(join(bin, tool), STUB, { mode: 0o755 });
    }
    for (const directory of ORDER) {
      mkdirSync(join(root, 'packages', directory), { recursive: true });
      writeFileSync(
        join(root, 'packages', directory, 'package.json'),
        JSON.stringify({ version: '1.2.3' }),
      );
    }
    writeFileSync(join(root, 'calls'), '');

    const result = runScript('publish-packages.ts', mode, {
      PATH: bin,
      TMPDIR: temp,
      ANSWERS: JSON.stringify(answers),
      ...env,
    });
    const calls = readFileSync(join(root, 'calls'), 'utf8').split('\n');
    return {
      ...result,
      calls: calls.filter(Boolean),
      published: calls.flatMap(
        (call) =>
          /^npm publish --access public .*\/([^/]+)\.tgz$/.exec(call)?.[1] ??
          [],
      ),
      leftovers: readdirSync(temp),
    };
  }

  it('publishes missing versions in dependency order', () => {
    const result = publish(['--publish'], { default: MISSING });

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.published).toEqual(ORDER);
    expect(result.leftovers).toEqual([]);
  });

  it('skips a version npm already has, so a rerun finishes the rest', () => {
    const result = publish(['--publish'], {
      default: MISSING,
      '@open-agent-toolkit/control-plane@1.2.3': EXISTS,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      'Skipping @open-agent-toolkit/control-plane@1.2.3',
    );
    expect(result.published).toEqual(ORDER.slice(1));
  });

  it.each([
    ['E401', npmError('E401', '401 Unauthorized')],
    ['E503', npmError('E503', '503 Service Unavailable')],
    ['ECONNREFUSED', npmError('ECONNREFUSED', 'FetchError')],
    ['unexpected answer, exit 1', { status: 1, stdout: '' }],
    ['unexpected answer, exit 0', { status: 0, stdout: '' }],
  ])('stops without publishing when npm answers %s', (reason, answer) => {
    for (const mode of ['--publish', '--dry-run']) {
      rmSync(root, { recursive: true, force: true });
      mkdirSync(root);
      const result = publish([mode], { default: answer });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        `Could not determine whether @open-agent-toolkit/control-plane@1.2.3 is on npm (${reason})`,
      );
      expect(result.calls).toHaveLength(2);
      expect(result.published).toEqual([]);
      expect(result.leftovers).toEqual([]);
    }
  });

  it('stops at the first package that fails to publish', () => {
    const result = publish(
      ['--publish'],
      { default: MISSING },
      { PUBLISH_STATUS: '1' },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('npm publish');
    expect(result.published).toEqual(['control-plane']);
    expect(result.leftovers).toEqual([]);
  });

  it('stops when packing writes no tarball', () => {
    const result = publish(
      ['--publish'],
      { default: MISSING },
      { PACK: 'empty' },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Expected pnpm pack to write one tarball');
    expect(result.published).toEqual([]);
  });

  it('packs and reports every package in a dry run, and never publishes', () => {
    const result = publish(['--dry-run'], {
      default: MISSING,
      '@open-agent-toolkit/cli@1.2.3': EXISTS,
    });

    expect(result.status).toBe(0);
    expect(result.stdout.match(/Tarball ready for/g)).toHaveLength(5);
    expect(result.calls.filter((call) => /^npm publish/.test(call))).toEqual(
      [],
    );
  });

  it('does nothing without an explicit mode', () => {
    const result = publish([], { default: MISSING });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage:');
    expect(result.calls).toEqual([]);
  });
});
