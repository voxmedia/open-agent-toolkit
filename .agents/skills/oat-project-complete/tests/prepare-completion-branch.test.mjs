import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('../scripts/prepare-completion-branch.mjs', import.meta.url),
);
const cli = fileURLToPath(
  new URL('../../../../packages/cli/dist/index.js', import.meta.url),
);
const originalUrl = 'https://github.com/example/project/pull/17';
// Synthetic values at the external gh boundary. Schema provenance: read-only
// gh pr view https://github.com/voxmedia/open-agent-toolkit/pull/419 on
// 2026-11-11, --json url,number,state,baseRefName,headRefName,headRefOid:
// {"baseRefName":"main","headRefName":"chore/complete-goal-delivery-freshness",
// "headRefOid":"cc3a209aafbcc926062722ea8ec576d07b98cc12","number":419,
// "state":"MERGED","url":"https://github.com/voxmedia/open-agent-toolkit/pull/419"}.
// Raw capture: .oat/analysis/complete-after-merge-p02/gh-schema.json.
// Git repositories, state files, branch switching and the shipped parser are real.
function fixture(
  scope = 'shared',
  additionalSharedProjects = [],
  workflowMode = 'goal',
) {
  const temp = mkdtempSync(join(realpathSync(tmpdir()), 'oat-completion-p02-'));
  const repo = join(temp, 'repo');
  const remote = join(temp, 'remote.git');
  const bin = join(temp, 'bin');
  mkdirSync(repo);
  mkdirSync(bin);
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  execFileSync('git', ['init', '--bare', remote], { stdio: 'ignore' });
  git('init', '-b', 'release');
  git('config', 'user.email', 'probe@example.com');
  git('config', 'user.name', 'Completion probe');
  git('config', 'core.hooksPath', '/dev/null');
  git('remote', 'add', 'origin', remote);
  writeFileSync(
    join(repo, '.gitignore'),
    '.oat/projects/local/\n.oat/projects/synced/*/\n',
  );
  const projectRelative = `.oat/projects/${scope}/probe`;
  const project = join(repo, projectRelative);
  mkdirSync(project, { recursive: true });
  const snapshot =
    workflowMode === 'quick'
      ? '\noat_post_implement_sequence: {status: complete, pre_approval: [], pre_approval_completed: [], approval: not_required, post_approval: [], post_approval_completed: []}'
      : '';
  const state = `---\noat_workflow_mode: ${workflowMode}${snapshot}\noat_pr_status: open\noat_pr_url: ${originalUrl}\noat_deliveries: [] # bookkeeping must not enter coverage\n---\n# Probe\n`;
  writeFileSync(join(project, 'state.md'), state);
  writeFileSync(join(project, 'plan.md'), '# Approved project\n');
  if (scope === 'synced') {
    writeFileSync(
      `${project}.json`,
      `${JSON.stringify({
        schemaVersion: 1,
        slug: 'probe',
        scope: 'synced',
        ref: 'refs/oat/projects/probe',
        remote: 'origin',
        status: 'active',
        createdAt: '2026-11-11T00:00:00Z',
        completedAt: null,
      })}\n`,
    );
    git(
      'worktree',
      'add',
      '--orphan',
      '-b',
      'project-probe',
      `${project}-owner`,
    );
    // Keep the actual retained worktree at the expected ignored project path.
    rmSync(project, { recursive: true });
    git('worktree', 'move', `${project}-owner`, project);
    execFileSync('git', [
      '-C',
      project,
      'config',
      'user.email',
      'probe@example.com',
    ]);
    writeFileSync(join(project, 'state.md'), state);
    writeFileSync(join(project, 'plan.md'), '# Approved project\n');
    execFileSync('git', ['-C', project, 'add', '.']);
    execFileSync('git', ['-C', project, 'commit', '-m', 'Retained project'], {
      stdio: 'ignore',
    });
    git(
      'update-ref',
      'refs/oat/projects/probe',
      execFileSync('git', ['-C', project, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim(),
    );
  }
  for (const name of additionalSharedProjects) {
    const extra = join(repo, '.oat/projects/shared', name);
    mkdirSync(extra, { recursive: true });
    writeFileSync(join(extra, 'state.md'), state);
    writeFileSync(join(extra, 'plan.md'), '# Approved batch member\n');
  }
  git('add', '.');
  git('commit', '-m', 'Initial inputs');
  git('switch', '-c', 'feature');
  writeFileSync(join(repo, 'feature.txt'), 'Delivered code\n');
  git('add', 'feature.txt');
  git('commit', '-m', 'Delivery');
  const originalHead = git('rev-parse', 'HEAD');
  git('switch', 'release');
  git('merge', '--squash', 'feature');
  git('commit', '-m', 'Squash delivery');
  writeFileSync(
    join(repo, 'upstream.txt'),
    'New upstream work after delivery\n',
  );
  git('add', 'upstream.txt');
  git('commit', '-m', 'Updated base');
  const base = git('rev-parse', 'HEAD');
  git('push', '-u', 'origin', 'release');
  git('switch', 'feature');
  const log = join(temp, 'gh-calls.jsonl');
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env node\nconst fs=require('node:fs'); const a=process.argv.slice(2); fs.appendFileSync(process.env.P02_GH_LOG,JSON.stringify(a)+'\\n'); if(process.env.P02_GH_FAIL==='true') process.exit(1); if(a[0]==='repo') console.log(JSON.stringify({nameWithOwner:'example/project'})); else if(a[1]==='view') console.log(process.env.P02_GH_PR); else if(a[1]==='list') console.log(process.env.P02_GH_FOLLOWUPS||'[]'); else if(a[1]==='create') console.log(process.env.P02_CREATE_PR_URL||'https://github.com/example/project/pull/18'); else if(a[1]==='edit') {} else process.exit(9);\n`,
    { mode: 0o755 },
  );
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    P02_GH_LOG: log,
    P02_GH_PR: JSON.stringify({
      url: originalUrl,
      number: 17,
      state: 'MERGED',
      baseRefName: 'release',
      headRefName: 'feature',
      headRefOid: originalHead,
    }),
  };
  const invoke = (extra = [], overrides = {}) =>
    spawnSync(
      process.execPath,
      [
        script,
        '--action',
        'prepare',
        '--project-path',
        projectRelative,
        '--scope',
        scope,
        '--pr-url',
        originalUrl,
        '--authority',
        'Approved brief covers bookkeeping publication',
        ...extra,
      ],
      { cwd: repo, env: { ...env, ...overrides }, encoding: 'utf8' },
    );
  return {
    temp,
    repo,
    project,
    projectRelative,
    state,
    git,
    base,
    env,
    log,
    invoke,
    cleanup: () => rmSync(temp, { recursive: true, force: true }),
  };
}

function success(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function refused(result, code) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(JSON.parse(result.stderr).code, code);
}

test('stale-open negative control: old path stays on feature; live merged path starts at updated base and commits only completion', () => {
  const f = fixture();
  try {
    // Reconstruct the pre-fix Step 2 decision from 515f630e64becdbc87a6d2cd49b46026590bee32
    // with a stale-open input, then execute an ordinary current-branch commit.
    // The divergence refusal and ancestry assertions below demonstrate the failure.
    const oldDecision = execFileSync(
      'bash',
      [
        '-c',
        'oat_pr_status=open; WAS_PR_OPEN_AT_START=false; if [[ "$oat_pr_status" == open ]]; then WAS_PR_OPEN_AT_START=true; fi; printf "%s" "$WAS_PR_OPEN_AT_START"',
      ],
      { encoding: 'utf8' },
    );
    assert.equal(oldDecision, 'true');
    assert.equal(f.git('branch', '--show-current'), 'feature');
    writeFileSync(join(f.project, 'summary.md'), '# Completion\n');
    f.git('add', `${f.projectRelative}/summary.md`);
    f.git('commit', '-m', 'Old current-branch completion');
    assert.notEqual(f.git('merge-base', f.base, 'HEAD'), f.base);
    refused(f.invoke(), 'E_DIVERGENT_COMPLETION');
    // Preserve old failure on its branch; return to the exact merged head.
    f.git('branch', 'old-completion-control');
    f.git('switch', '--detach', JSON.parse(f.env.P02_GH_PR).headRefOid);
    const prepared = success(f.invoke());
    assert.equal(prepared.observedStatus, 'merged');
    assert.equal(prepared.wasOpen, false);
    assert.equal(prepared.baseBranch, 'release');
    assert.equal(prepared.baseHead, f.base);
    assert.equal(f.git('rev-parse', 'HEAD'), f.base);
    assert.equal(
      readFileSync(join(f.repo, 'upstream.txt'), 'utf8'),
      'New upstream work after delivery\n',
    );
    writeFileSync(
      join(f.project, 'state.md'),
      f.state.replace('oat_pr_status: open', 'oat_pr_status: merged'),
    );
    writeFileSync(join(f.project, 'summary.md'), '# Completion\n');
    const check = spawnSync(
      process.execPath,
      [cli, 'project', 'check-state', f.project, '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(check.status, 0, check.stderr);
    f.git(
      'add',
      `${f.projectRelative}/state.md`,
      `${f.projectRelative}/summary.md`,
    );
    f.git('commit', '-m', 'Completion only');
    assert.equal(f.git('merge-base', f.base, 'HEAD'), f.base);
    assert.deepEqual(
      f.git('diff', '--name-only', `${f.base}..HEAD`).split('\n'),
      [`${f.projectRelative}/state.md`, `${f.projectRelative}/summary.md`],
    );
    const state = readFileSync(join(f.project, 'state.md'), 'utf8');
    assert.match(state, /oat_pr_status: merged/);
    assert.match(state, /oat_deliveries: \[\]/);
    assert.match(state, /pull\/17/);
    const reused = success(f.invoke());
    assert.equal(reused.branch, prepared.branch);
    assert.equal(f.git('rev-list', '--count', `${f.base}..HEAD`), '1');
    const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
    const explicitPush = skill
      .slice(skill.indexOf('For a prepared follow-up outside'))
      .match(/```bash\n([\s\S]*?)\n```/)[1];
    const pushed = spawnSync('bash', ['-c', explicitPush], {
      cwd: f.repo,
      encoding: 'utf8',
      env: {
        ...f.env,
        COMPLETION_FOLLOWUP: 'true',
        COMPLETION_BRANCH: prepared.branch,
        PROJECT_SCOPE: 'shared',
        SHOULD_ARCHIVE: 'true',
      },
    });
    assert.equal(pushed.status, 0, pushed.stderr);
    assert.equal(f.git('rev-parse', '@{u}'), f.git('rev-parse', 'HEAD'));

    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.ok(calls.every((args) => !['edit', 'create'].includes(args[1])));
  } finally {
    f.cleanup();
  }
});

test('live open and no-tracked-PR controls preserve current branch and bytes without observing a fictitious status', () => {
  const f = fixture();
  try {
    const before = f.git('rev-parse', 'HEAD');
    const open = success(
      f.invoke([], {
        P02_GH_PR: JSON.stringify({
          ...JSON.parse(f.env.P02_GH_PR),
          state: 'OPEN',
        }),
      }),
    );
    assert.equal(open.observedStatus, 'open');
    assert.equal(open.wasOpen, true);
    assert.equal(open.followup, false);
    const none = success(f.invoke(['--pr-url', ''], { P02_GH_FAIL: 'true' }));
    assert.equal(none.observedStatus, '');
    assert.equal(none.observedAt, '');
    assert.equal(none.wasOpen, false);
    assert.equal(f.git('rev-parse', 'HEAD'), before);
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
  } finally {
    f.cleanup();
  }
});

test('closed tracked PR keeps interactive completion on its branch without follow-up authority', () => {
  const f = fixture();
  try {
    const before = f.git('rev-parse', 'HEAD');
    const closed = success(
      f.invoke(['--authority', ''], {
        P02_GH_PR: JSON.stringify({
          ...JSON.parse(f.env.P02_GH_PR),
          state: 'CLOSED',
        }),
      }),
    );
    assert.equal(closed.observedStatus, 'closed');
    assert.equal(closed.originalPrUrl, originalUrl);
    assert.match(closed.observedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(closed.wasOpen, false);
    assert.equal(closed.followup, false);
    assert.equal(closed.branch, '');
    assert.equal(f.git('rev-parse', 'HEAD'), before);
    assert.equal(f.git('branch', '--show-current'), 'feature');
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
    assert.deepEqual(
      readFileSync(f.log, 'utf8')
        .trim()
        .split('\n')
        .map(JSON.parse)
        .map((args) => args.slice(0, 2)),
      [['pr', 'view']],
    );
  } finally {
    f.cleanup();
  }
});

for (const shell of ['bash', 'zsh']) {
  test(
    `follow-up push guard preserves its truth table in ${shell}`,
    {
      skip: spawnSync(shell, ['--version']).error?.code === 'ENOENT',
    },
    () => {
      const skill = readFileSync(
        new URL('../SKILL.md', import.meta.url),
        'utf8',
      );
      const section = skill.slice(
        skill.indexOf('For a prepared follow-up outside'),
        skill.indexOf('### Step 11:'),
      );
      const block = section.match(/```bash\n([\s\S]*?)\n```/)[1];
      for (const [followup, scope, archive, expected] of [
        ['true', 'shared', 'true', 'push --set-upstream origin bookkeeping\n'],
        ['true', 'synced', 'false', 'push --set-upstream origin bookkeeping\n'],
        ['true', 'synced', 'true', ''],
        ['false', 'shared', 'false', ''],
      ]) {
        const result = spawnSync(
          shell,
          ['-c', `git() { printf "%s\\n" "$*"; }\n${block}`],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              COMPLETION_FOLLOWUP: followup,
              PROJECT_SCOPE: scope,
              SHOULD_ARCHIVE: archive,
              COMPLETION_BRANCH: 'bookkeeping',
            },
          },
        );
        assert.equal(result.status, 0, result.stderr);
        assert.equal(
          result.stdout,
          expected,
          `${followup}/${scope}/${archive}`,
        );
      }
    },
  );
}

test('failed observation and missing explicit authority stop before state/branch writes', () => {
  const f = fixture();
  try {
    const before = f.git('rev-parse', 'HEAD');
    refused(f.invoke([], { P02_GH_FAIL: 'true' }), 'E_COMPLETION_PREPARE');
    refused(f.invoke(['--authority', '']), 'E_FOLLOWUP_AUTHORITY');
    assert.equal(f.git('rev-parse', 'HEAD'), before);
    assert.equal(f.git('branch', '--show-current'), 'feature');
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
  } finally {
    f.cleanup();
  }
});

test('real status-shell output composes with observation for null and open PRs', () => {
  const f = fixture();
  try {
    writeFileSync(
      join(f.temp, 'bin', 'oat'),
      `#!/bin/sh\nexec node "${cli}" "$@"\n`,
      { mode: 0o755 },
    );
    const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
    const section = skill.slice(
      skill.indexOf('### Step 1.75:'),
      skill.indexOf('### Step 2:'),
    );
    const blocks = [...section.matchAll(/```bash\n([\s\S]*?)\n```/g)].map(
      (match) => match[1],
    );
    const report =
      '\nprintf "%s|%s|%s" "$ORIGINAL_PR_URL" "$OBSERVED_PR_STATUS" "$PR_STATUS_OBSERVED_AT"';
    const env = {
      ...f.env,
      SKILL_DIR: fileURLToPath(new URL('..', import.meta.url)),
      PROJECT_PATH: f.projectRelative,
      ACTIVE_PROJECT_PATH: f.projectRelative,
    };
    writeFileSync(
      join(f.project, 'state.md'),
      f.state
        .replace('oat_pr_status: open', 'oat_pr_status: null')
        .replace(originalUrl, 'null'),
    );
    for (const block of [
      blocks[0],
      `eval "$(oat project status --project-path "$PROJECT_PATH" --shell oat_pr_url=project.prUrl)"\n${blocks[1]}`,
    ]) {
      const result = spawnSync('bash', ['-c', block + report], {
        cwd: f.repo,
        env,
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, '||');
    }
    assert.equal(readFileSync(f.log, { encoding: 'utf8', flag: 'a+' }), '');
    writeFileSync(join(f.project, 'state.md'), f.state);
    const open = spawnSync('bash', ['-c', blocks[0] + report], {
      cwd: f.repo,
      env: {
        ...env,
        P02_GH_PR: JSON.stringify({
          ...JSON.parse(f.env.P02_GH_PR),
          state: 'OPEN',
        }),
      },
      encoding: 'utf8',
    });
    assert.equal(open.status, 0, open.stderr);
    assert.match(open.stdout, /\|open\|\d{4}-/);
  } finally {
    f.cleanup();
  }
});

for (const change of ['missing', 'different']) {
  test(`synced parent record ${change} on updated base refuses before switching`, () => {
    const f = fixture('synced');
    try {
      const originalRecord = readFileSync(`${f.project}.json`, 'utf8');
      f.git('switch', 'release');
      if (change === 'missing') f.git('rm', `${f.projectRelative}.json`);
      else {
        writeFileSync(
          `${f.project}.json`,
          originalRecord.replace('active', 'complete'),
        );
        f.git('add', `${f.projectRelative}.json`);
      }
      f.git('commit', '-m', 'Changed base discovery record');
      f.git('push', 'origin', 'release');
      f.git('switch', 'feature');
      refused(f.invoke(), 'E_COMPLETION_INPUTS');
      assert.equal(f.git('branch', '--show-current'), 'feature');
      assert.equal(readFileSync(`${f.project}.json`, 'utf8'), originalRecord);
    } finally {
      f.cleanup();
    }
  });
}

test('dirty and divergent shared inputs remain intact and refuse preparation', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.project, 'state.md'), `${f.state}\nUncommitted\n`);
    refused(f.invoke(), 'E_DIRTY_COMPLETION');
    assert.match(
      readFileSync(join(f.project, 'state.md'), 'utf8'),
      /Uncommitted/,
    );
    f.git('add', `${f.projectRelative}/state.md`);
    f.git('commit', '-m', 'Unmerged project edits');
    refused(f.invoke(), 'E_DIVERGENT_COMPLETION');
    assert.match(
      readFileSync(join(f.project, 'state.md'), 'utf8'),
      /Uncommitted/,
    );
  } finally {
    f.cleanup();
  }
});

test('synced retained owner and bytes survive parent fresh-base preparation', () => {
  const f = fixture('synced');
  try {
    const prepared = success(f.invoke());
    assert.equal(prepared.baseHead, f.base);
    assert.equal(prepared.followup, true);
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
    assert.equal(f.git('ls-files', '--', f.projectRelative), '');
    assert.equal(
      execFileSync('git', ['-C', f.project, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim(),
      f.git('rev-parse', 'refs/oat/projects/probe'),
    );
  } finally {
    f.cleanup();
  }
});

// Protects the actual resume/closeout boundary: helper-only controls cannot
// detect an unnecessary original-branch push or an early pointer clear.
for (const outcome of [
  'delivered',
  'stale-base',
  'missed-merge',
  'changed-export',
  'divergent',
]) {
  test(`merged-later terminal archive ${outcome}: shipped resume preserves delivery and pointer ownership`, async () => {
    const { archiveProjectOnCompletion } =
      await import('../../../../packages/cli/dist/commands/project/archive/archive-utils.js');
    const f = fixture('synced');
    try {
      const summary = '# Terminal summary\n';
      writeFileSync(
        join(f.project, 'state.md'),
        f.state.replace(
          '---\n# Probe',
          'oat_lifecycle: complete\noat_phase: archived\n---\n# Probe',
        ),
      );
      writeFileSync(join(f.project, 'summary.md'), summary);
      execFileSync('git', ['-C', f.project, 'add', 'state.md', 'summary.md']);
      execFileSync(
        'git',
        ['-C', f.project, 'commit', '-m', 'Complete project'],
        { stdio: 'ignore' },
      );
      const source = execFileSync(
        'git',
        ['-C', f.project, 'rev-parse', 'HEAD'],
        { encoding: 'utf8' },
      ).trim();
      f.git('update-ref', 'refs/oat/projects/probe', source);
      f.git('push', 'origin', 'refs/oat/projects/probe');
      writeFileSync(
        join(f.repo, '.gitignore'),
        `${readFileSync(join(f.repo, '.gitignore'), 'utf8')}.oat/projects/archived/\n.oat/config.local.json\n.oat/state.md\n`,
      );
      writeFileSync(
        join(f.repo, '.oat/config.json'),
        JSON.stringify({
          archive: {
            summaryExportPath: '.oat/repo/reference/project-summaries',
          },
        }),
      );
      f.git('add', '.gitignore', '.oat/config.json');
      f.git('commit', '-m', 'Ignore archive and local config');
      f.git('push', '-u', 'origin', 'feature');
      const beforeArchive = f.git('rev-parse', 'HEAD');
      assert.equal(
        success(
          f.invoke(['--action', 'observe'], {
            P02_GH_PR: JSON.stringify({
              ...JSON.parse(f.env.P02_GH_PR),
              state: 'OPEN',
              headRefOid: beforeArchive,
            }),
          }),
        ).observedStatus,
        'open',
      );
      const report = await archiveProjectOnCompletion({
        repoRoot: f.repo,
        projectPath: f.project,
        projectName: 'probe',
        projectsRoot: '.oat/projects/shared',
        summaryExportPath: '.oat/repo/reference/project-summaries',
        s3SyncOnComplete: false,
      });
      const lifecycle = report.lifecycleCommit;
      assert.equal(f.git('rev-parse', 'HEAD'), lifecycle);
      assert.throws(() => readFileSync(join(f.project, 'state.md')), {
        code: 'ENOENT',
      });
      const mergedHead = outcome === 'missed-merge' ? beforeArchive : lifecycle;
      if (outcome !== 'missed-merge') f.git('push');
      f.git('switch', 'release');
      if (outcome === 'stale-base') {
        // Model a clean older base with normal local-runtime ignores, before
        // the project and its archive exports reached base.
        f.git('checkout', 'feature', '--', '.gitignore', '.oat/config.json');
        f.git('rm', `${f.projectRelative}.json`);
        f.git('commit', '-m', 'Base runtime configuration before archive');
        f.git('branch', 'stale-base');
      }
      f.git('merge', '--squash', mergedHead);
      f.git('commit', '-m', 'Merge original after archive interruption');
      if (outcome === 'changed-export') {
        writeFileSync(
          report.summaryExportFile,
          '# Different exported summary\n',
        );
        f.git('add', report.summaryExportFile);
        f.git('commit', '-m', 'Change archive export on base');
      }
      f.git('push');
      const deliveredBase = f.git('rev-parse', 'HEAD');
      f.git('switch', 'feature');
      if (outcome === 'divergent') {
        writeFileSync(join(f.repo, 'local-work.txt'), 'Unmerged local work\n');
        f.git('add', 'local-work.txt');
        f.git('commit', '-m', 'Preserve work after archive');
      }
      const resumeHead = f.git(
        'rev-parse',
        outcome === 'stale-base' ? 'stale-base' : 'HEAD',
      );
      // A squash-delivered receipt deliberately is not an ancestor of base.
      assert.equal(
        spawnSync(
          'git',
          ['merge-base', '--is-ancestor', lifecycle, 'origin/release'],
          { cwd: f.repo },
        ).status,
        1,
      );
      writeFileSync(
        join(f.temp, 'bin/oat'),
        `#!/bin/sh\nexec '${process.execPath}' '${cli}' "$@"\n`,
        { mode: 0o755 },
      );
      const trace = join(f.temp, 'resume-git-trace.jsonl');
      const env = {
        ...f.env,
        SKILL_DIR: fileURLToPath(new URL('..', import.meta.url)),
        P02_GH_PR: JSON.stringify({
          ...JSON.parse(f.env.P02_GH_PR),
          headRefOid: mergedHead,
        }),
        GIT_TRACE2_EVENT: trace,
      };
      execFileSync(
        process.execPath,
        [cli, 'config', 'set', 'activeProject', f.projectRelative],
        { cwd: f.repo, env, stdio: 'pipe' },
      );
      const remoteFeature = f.git('rev-parse', 'origin/feature');
      const branches = f.git(
        'for-each-ref',
        '--format=%(refname)',
        'refs/heads',
      );
      const skill = readFileSync(
        new URL('../SKILL.md', import.meta.url),
        'utf8',
      );
      const block = (section, index = 0) =>
        [...section.matchAll(/```bash\n([\s\S]*?)```/g)][index][1];
      const entry = [0, 1]
        .map((index) =>
          block(skill.split('### Step 1:')[1].split('### Step 1.5:')[0], index),
        )
        .join('\n');
      const resume = block(
        skill.split('### Step 1.75:')[1].split('### Step 2:')[0],
        1,
      );
      const links = block(
        skill.split('### Step 8.6:')[1].split('### Step 9:')[0],
      );
      const commit = block(
        skill.split('### Step 10:')[1].split('### Step 11:')[0],
      );
      const push = block(
        skill.split('### Step 10:')[1].split('### Step 11:')[0],
        1,
      );
      const publish = block(
        skill.split('### Step 11:')[1].split('### Step 11.5:')[0],
      );
      const sync = block(
        skill.split('### Step 11.5:')[1].split('### Step 12:')[0],
      );
      const clear = block(skill.split('### Step 12:')[1]);
      writeFileSync(trace, '');
      writeFileSync(f.log, '');
      const result = spawnSync(
        'bash',
        [
          '-c',
          [
            entry,
            // Resume a carried real terminal receipt after returning to an older
            // base checkout; no archive producer is mocked or replayed there.
            outcome === 'stale-base'
              ? 'git switch stale-base && test ! -f "$SUMMARY_EXPORT_FILE" || exit 1'
              : ':',
            resume,
            'printf "DELIVERY_ACCEPTED:%s\\n" "$COMPLETION_ARCHIVE_DELIVERED"',
            links,
            commit,
            push,
            `if [[ "$SHOULD_OPEN_PR" == true ]]; then\n${publish}\nfi`,
            sync,
            'if [[ "$SHOULD_SYNC_PR" == true ]]; then gh pr edit "$ORIGINAL_PR_URL" --body-file unexpected; fi',
            'printf "RESUME:%s|%s|%s|%s\\n" "$COMPLETION_ARCHIVE_DELIVERED" "$OBSERVED_PR_STATUS" "$SHOULD_OPEN_PR" "$SHOULD_SYNC_PR"',
            clear,
          ].join('\n'),
        ],
        { cwd: f.repo, env, encoding: 'utf8' },
      );
      const pointer = execFileSync(
        process.execPath,
        [cli, 'config', 'get', 'activeProject'],
        { cwd: f.repo, env, encoding: 'utf8' },
      ).trim();
      if (outcome === 'delivered' || outcome === 'stale-base') {
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.match(result.stdout, /RESUME:true\|merged\|false\|false/);
        assert.equal(pointer, '');
        if (outcome === 'delivered') {
          // A completion still publishing links must keep the real renderer and
          // local export validation; the delivered-only bypass cannot be global.
          const render = (summaryExport) =>
            spawnSync(
              'bash',
              ['-c', `${links}\nprintf '%s' "$FINAL_PROJECT_LINKS"`],
              {
                cwd: f.repo,
                env: {
                  ...env,
                  PROJECT_NAME: 'probe',
                  SUMMARY_EXPORT_FILE: summaryExport,
                  COMPLETION_ARCHIVE_DELIVERED: 'false',
                },
                encoding: 'utf8',
              },
            );
          const validLinks = render(report.summaryExportFile);
          assert.equal(validLinks.status, 0, validLinks.stderr);
          assert.match(validLinks.stdout, /<!-- oat:project-links:start -->/);
          assert.equal(render(`${report.summaryExportFile}-missing`).status, 1);
        }
        const receipt = JSON.parse(result.stdout.split('\n')[0]).archiveReport;
        const wrongCommit = f.invoke([
          '--action',
          'resume',
          '--archive-pr-status',
          'open',
          '--archive-receipt',
          JSON.stringify({ ...receipt, lifecycleCommit: beforeArchive }),
        ]);
        refused(wrongCommit, 'E_COMPLETION_RESUME');
        assert.match(
          JSON.parse(wrongCommit.stderr).message,
          /lifecycle commit does not match/,
        );
        refused(
          f.invoke([
            '--action',
            'resume',
            '--archive-pr-status',
            'merged',
            '--archive-receipt',
            JSON.stringify(receipt),
          ]),
          'E_COMPLETION_RESUME',
        );
      } else if (outcome === 'divergent') {
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stderr, /E_DIVERGENT_COMPLETION/);
        assert.equal(pointer, f.projectRelative);
        assert.equal(
          readFileSync(join(f.repo, 'local-work.txt'), 'utf8'),
          'Unmerged local work\n',
        );
      } else {
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stderr, /E_COMPLETION_BOOKKEEPING_PENDING/);
        assert.match(result.stderr, new RegExp(lifecycle));
        assert.match(result.stderr, /origin\/release/);
        assert.match(result.stderr, /Retain the active pointer/);
        assert.ok(
          result.stderr.includes(
            outcome === 'missed-merge'
              ? `${f.projectRelative}.json`
              : '.oat/repo/reference/project-summaries/',
          ),
        );
        assert.equal(pointer, f.projectRelative);
      }
      assert.equal(f.git('rev-parse', 'origin/feature'), remoteFeature);
      assert.equal(f.git('rev-parse', 'HEAD'), resumeHead);
      assert.equal(
        f.git('for-each-ref', '--format=%(refname)', 'refs/heads'),
        branches,
      );
      assert.equal(f.git('status', '--porcelain'), '');
      assert.throws(() => readFileSync(join(f.project, 'state.md')), {
        code: 'ENOENT',
      });
      if (outcome === 'stale-base') {
        assert.throws(() => readFileSync(report.summaryExportFile), {
          code: 'ENOENT',
        });
        assert.equal(
          f.git(
            'show',
            `${deliveredBase}:.oat/repo/reference/project-summaries/${report.summaryExportFile.split('/').at(-1)}`,
          ),
          summary.trim(),
        );
      } else {
        assert.equal(readFileSync(report.summaryExportFile, 'utf8'), summary);
      }
      const gitStarts = readFileSync(trace, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(JSON.parse)
        .filter((event) => event.event === 'start');
      assert.ok(
        !gitStarts.some((event) => event.argv.includes('push')),
        'resume must not push the merged original',
      );
      const ghCalls = readFileSync(f.log, 'utf8')
        .trim()
        .split('\n')
        .map(JSON.parse);
      assert.ok(
        ghCalls.every(
          (args) =>
            args[0] === 'repo' || (args[0] === 'pr' && args[1] === 'view'),
        ),
        'resume must not create/edit a PR or look for a new follow-up',
      );
    } finally {
      f.cleanup();
    }
  });
}

for (const binding of ['missing', 'mismatched', 'lost-branch']) {
  test(`prepared archive resume refuses ${binding} preparation binding`, () => {
    const f = fixture('synced');
    try {
      const prepared = success(f.invoke());
      rmSync(f.project, { recursive: true });
      const key = `branch.${prepared.branch}.oat-completion`;
      if (binding === 'missing') f.git('config', '--local', '--unset', key);
      else if (binding === 'lost-branch') {
        f.git('switch', 'feature');
        f.git('update-ref', '-d', `refs/heads/${prepared.branch}`);
      } else
        f.git(
          'config',
          '--local',
          key,
          JSON.stringify({
            ...JSON.parse(f.git('config', '--local', '--get', key)),
            scope: 'shared',
          }),
        );
      const result = f.invoke([
        '--action',
        'resume',
        '--archive-pr-status',
        'open',
        '--archive-receipt',
        '{}',
      ]);
      refused(result, 'E_COMPLETION_RESUME');
      assert.match(
        JSON.parse(result.stderr).message,
        binding === 'missing'
          ? /lacks a valid preparation binding/
          : binding === 'lost-branch'
            ? /No prepared follow-up exists/
            : /binding differs/,
      );
      assert.equal(
        f.git('branch', '--show-current'),
        binding === 'lost-branch' ? 'feature' : prepared.branch,
      );
    } finally {
      f.cleanup();
    }
  });
}

test('resume reuses observed open follow-up; archive resume needs no retired project and cannot duplicate a closed follow-up', () => {
  const f = fixture('synced');
  try {
    const prepared = success(f.invoke());
    const followup = {
      url: 'https://github.com/example/project/pull/18',
      state: 'OPEN',
      headRefName: prepared.branch,
      baseRefName: 'release',
    };
    const reused = success(
      f.invoke([], { P02_GH_FOLLOWUPS: JSON.stringify([followup]) }),
    );
    assert.equal(reused.followupPrUrl, followup.url);
    assert.equal(reused.branch, prepared.branch);
    rmSync(f.project, { recursive: true });
    const resumed = success(
      f.invoke(['--action', 'resume', '--authority', ''], {
        P02_GH_FOLLOWUPS: JSON.stringify([followup]),
      }),
    );
    assert.equal(resumed.followupPrUrl, followup.url);
    refused(
      f.invoke(['--action', 'resume'], {
        P02_GH_FOLLOWUPS: JSON.stringify([{ ...followup, state: 'MERGED' }]),
      }),
      'E_COMPLETION_RESUME',
    );
    assert.equal(f.git('branch', '--show-current'), prepared.branch);
  } finally {
    f.cleanup();
  }
});

test('shared inputs missing from the updated base stop without silently retiring the local project', () => {
  const f = fixture();
  try {
    f.git('switch', 'release');
    f.git('rm', '-r', f.projectRelative);
    f.git('commit', '-m', 'Retire project on base');
    f.git('push');
    f.git('switch', 'feature');
    refused(f.invoke(), 'E_COMPLETION_INPUTS');
    assert.equal(f.git('branch', '--show-current'), 'feature');
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
  } finally {
    f.cleanup();
  }
});

for (const state of ['OPEN', 'MERGED']) {
  test(`shipped completion keeps the observed stack base for the ${state} PR body`, () => {
    const f = fixture();
    try {
      f.git('branch', 'develop', 'feature^');
      f.git('branch', 'stack/lower', 'release');
      f.git('push', 'origin', 'develop', 'stack/lower');
      f.git('remote', 'set-head', 'origin', 'develop');
      const live = {
        ...JSON.parse(f.env.P02_GH_PR),
        state,
        baseRefName: 'stack/lower',
      };
      const skill = readFileSync(
        new URL('../SKILL.md', import.meta.url),
        'utf8',
      );
      const blocks = [...skill.matchAll(/^```bash\n([\s\S]*?)^```/gm)].map(
        (match) => match[1],
      );
      const observe = blocks.find((block) =>
        block.includes('--action observe'),
      );
      const draft = blocks.find((block) =>
        block.includes('# Resolution chain:'),
      );
      const create = blocks.find((block) => block.includes('FOLLOWUP_FIELDS='));
      let preparation = observe;
      if (state === 'MERGED') {
        const prepared = f.invoke(['--format', 'shell'], {
          P02_GH_PR: JSON.stringify(live),
        });
        assert.equal(prepared.status, 0, prepared.stderr);
        preparation = prepared.stdout;
      } else {
        f.git('switch', '-c', 'stack/upper', 'stack/lower');
        live.headRefName = 'stack/upper';
      }
      writeFileSync(join(f.repo, 'upper.txt'), 'Changes for this PR\n');
      f.git('add', 'upper.txt');
      f.git('commit', '-m', 'Upper layer change');
      if (state === 'OPEN') live.headRefOid = f.git('rev-parse', 'HEAD');
      const body = join(f.temp, 'body.md');
      writeFileSync(body, '# Completion bookkeeping\n');
      const result = spawnSync(
        'bash',
        [
          '-c',
          [
            'oat() { node "$OAT_TEST_CLI" "$@"; }',
            preparation,
            draft.replace('{base_arg if provided}', ''),
            'printf "Body base: %s\n" "$BASE_BRANCH"',
            state === 'MERGED' ? create : '',
          ].join('\n'),
        ],
        {
          cwd: f.repo,
          env: {
            ...f.env,
            P02_GH_PR: JSON.stringify(live),
            OAT_TEST_CLI: cli,
            SKILL_DIR: fileURLToPath(new URL('..', import.meta.url)),
            PROJECT_PATH: f.projectRelative,
            ACTIVE_PROJECT_PATH: f.projectRelative,
            PROJECT_SCOPE: 'shared',
            COMPLETION_BRANCH_SCRIPT: script,
            COMPLETION_FOLLOWUP_AUTHORITY: 'Existing approved brief',
            TMP_BODY: body,
          },
          encoding: 'utf8',
        },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Upper layer change/);
      assert.doesNotMatch(result.stdout, /Updated base|Squash delivery/);
      assert.match(result.stdout, /Body base: stack\/lower/);
      if (state === 'MERGED') {
        const calls = readFileSync(f.log, 'utf8')
          .trim()
          .split('\n')
          .map(JSON.parse);
        const invocation = calls.find((args) => args[1] === 'create');
        assert.equal(
          invocation[invocation.indexOf('--base') + 1],
          'stack/lower',
        );
      }
    } finally {
      f.cleanup();
    }
  });
}

test('shipped Step 11 creates/reuses a separate bookkeeping PR and its body sync targets only the follow-up', () => {
  const f = fixture();
  try {
    const prepared = success(f.invoke());
    const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
    const step11 = skill.slice(
      skill.indexOf('### Step 11: Open PR'),
      skill.indexOf('### Step 11.5:'),
    );
    const createBlock = step11.match(/```bash\n([\s\S]*?)\n```/)[1];
    const body = join(f.temp, 'body.md');
    writeFileSync(body, '# Completion bookkeeping\n');
    const env = {
      ...f.env,
      COMPLETION_FOLLOWUP: 'true',
      BASE_BRANCH: 'release',
      ACTIVE_PROJECT_PATH: f.projectRelative,
      PROJECT_SCOPE: 'shared',
      ORIGINAL_PR_URL: originalUrl,
      COMPLETION_BRANCH_SCRIPT: script,
      COMPLETION_FOLLOWUP_AUTHORITY: 'Existing approved brief',
      TMP_BODY: body,
    };
    const created = spawnSync('bash', ['-c', createBlock], {
      cwd: f.repo,
      env,
      encoding: 'utf8',
    });
    assert.equal(created.status, 0, created.stderr);
    const followup = {
      url: 'https://github.com/example/project/pull/18',
      state: 'OPEN',
      headRefName: prepared.branch,
      baseRefName: 'release',
    };
    const reused = spawnSync('bash', ['-c', createBlock], {
      cwd: f.repo,
      env: { ...env, P02_GH_FOLLOWUPS: JSON.stringify([followup]) },
      encoding: 'utf8',
    });
    assert.equal(reused.status, 0, reused.stderr);
    const selectTarget = skill
      .match(/   PR_REF="\$\{ORIGINAL_PR_URL[\s\S]*?\n   ```/)[0]
      .replace(/\n   ```$/, '');
    const syncGate = skill
      .slice(skill.indexOf('### Step 11.5:'))
      .match(/```bash\n([\s\S]*?)\n```/)[1];
    const sync = spawnSync(
      'bash',
      [
        '-c',
        `${syncGate}\nif [[ "$SHOULD_SYNC_PR" == "true" ]]; then\n${selectTarget}\ngh pr edit "$PR_REF" --body-file "$TMP_BODY"\nfi`,
      ],
      {
        cwd: f.repo,
        env: {
          ...env,
          FOLLOWUP_PR_URL: followup.url,
          FOLLOWUP_PR_STATUS: 'open',
          WAS_PR_OPEN_AT_START: 'false',
          PROJECT_SCOPE: 'shared',
          IS_DURABLE_PROJECT: 'true',
          SHOULD_ARCHIVE: 'true',
        },
        encoding: 'utf8',
      },
    );
    assert.equal(sync.status, 0, sync.stderr);
    for (const [controls, expected] of [
      [{ COMPLETION_FOLLOWUP: 'false', WAS_PR_OPEN_AT_START: 'true' }, 'true'],
      [
        { COMPLETION_FOLLOWUP: 'false', WAS_PR_OPEN_AT_START: 'false' },
        'false',
      ],
      [
        {
          COMPLETION_FOLLOWUP: 'true',
          FOLLOWUP_PR_STATUS: 'open',
          NEW_FOLLOWUP_CREATED: 'true',
        },
        'false',
      ],
    ]) {
      const gate = spawnSync(
        'bash',
        ['-c', `${syncGate}\nprintf '%s' "$SHOULD_SYNC_PR"`],
        {
          cwd: f.repo,
          env: {
            ...env,
            IS_DURABLE_PROJECT: 'true',
            SHOULD_ARCHIVE: 'true',
            ...controls,
          },
          encoding: 'utf8',
        },
      );
      assert.equal(gate.status, 0, gate.stderr);
      assert.equal(gate.stdout, expected);
    }
    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.equal(calls.filter((args) => args[1] === 'create').length, 1);
    assert.deepEqual(
      calls.filter((args) => args[1] === 'edit').map((args) => args[2]),
      [followup.url],
    );
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
  } finally {
    f.cleanup();
  }
});

test('synced dirty retained owner refuses preparation without replacing its work', () => {
  const f = fixture('synced');
  try {
    writeFileSync(
      join(f.project, 'state.md'),
      `${f.state}\nRetained owner edits\n`,
    );
    refused(f.invoke(), 'E_DIRTY_COMPLETION');
    assert.match(
      readFileSync(join(f.project, 'state.md'), 'utf8'),
      /Retained owner edits/,
    );
    assert.equal(f.git('branch', '--show-current'), 'feature');
  } finally {
    f.cleanup();
  }
});

// H1 probes reuse this fixture's real Git and compiled status producer. They
// execute the consumer's authority shell, completion's branch preparation and
// publication blocks, and batch sequencing; they do not simulate those rules.
const autoSkillRoot = fileURLToPath(
  new URL('../../oat-project-complete-auto', import.meta.url),
);
function autoComposition(
  f,
  {
    authorities = [],
    prState = 'MERGED',
    projectRelative = f.projectRelative,
    publish = true,
    returnToBase = false,
    followups = [],
    createdUrl = 'https://github.com/example/project/pull/18',
    noPr = false,
  } = {},
) {
  const auto = readFileSync(join(autoSkillRoot, 'SKILL.md'), 'utf8');
  const core = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
  const section = (source, start, end) =>
    source.slice(
      source.indexOf(start),
      source.indexOf(end, source.indexOf(start) + start.length),
    );
  const bash = (text) => text.match(/```bash\n([\s\S]*?)\n```/)[1];
  const preflight = bash(
    section(auto, '#### PR-merge precondition', '#### Answer table'),
  );
  const prepare = bash(section(core, '### Step 2.5:', '### Step 3:'));
  const create = bash(section(core, '### Step 11: Open PR', '### Step 11.5:'));
  const batchReturn = returnToBase
    ? bash(section(auto, '### Batch Mode', '### Step 6:'))
    : '';
  writeFileSync(
    join(f.temp, 'bin', 'oat'),
    `#!/bin/sh\nexec '${process.execPath}' '${cli}' "$@"\n`,
    { mode: 0o755 },
  );
  const body = join(f.temp, 'auto-body.md');
  writeFileSync(body, '# Completion bookkeeping\n');
  if (noPr)
    writeFileSync(
      join(f.repo, projectRelative, 'state.md'),
      f.state.replace(originalUrl, 'null'),
    );
  const commands = [preflight];
  if (publish) {
    // Step 5 applies the consumer decision after the core observation/answers
    // and before Step 2.5/11. Other lifecycle guards are covered by existing
    // closeout suites; these probes isolate the composing PR/authority seam.
    commands.push(
      'apply_auto_completion_pr_decision || exit 1',
      'CLOSEOUT_CHECK_ARGS=("$PROJECT_PATH" --json --autonomous)',
      prepare,
    );
    commands.push(
      `if [[ "$COMPLETION_FOLLOWUP" == true ]]; then\nprintf '# Bookkeeping\\n' > "$PROJECT_PATH/summary.md"\ngit add -- "$PROJECT_PATH/summary.md"\ngit -c core.hooksPath=/dev/null commit -m 'Completion bookkeeping' >/dev/null || exit 1\ngit push --set-upstream origin "$COMPLETION_BRANCH" >/dev/null 2>&1 || exit 1\nfi`,
    );
    commands.push(
      'apply_auto_completion_pr_decision || exit 1',
      `if [[ "$SHOULD_OPEN_PR" == true ]]; then\n${create}\nfi`,
      batchReturn,
    );
  }
  commands.push(`printf '\nAUTO_NEW_CREATED:%s\n' "$NEW_FOLLOWUP_CREATED"`);
  commands.push(
    `printf '\\nAUTO_RESULT:%s|%s|%s|%s\\n' "$SHOULD_OPEN_PR" "$COMPLETION_FOLLOWUP_AUTHORITY" "\${FOLLOWUP_PR_URL:-}" "\${COMPLETION_BRANCH:-}"`,
  );
  return spawnSync('bash', ['-c', commands.join('\n')], {
    cwd: f.repo,
    encoding: 'utf8',
    env: {
      ...f.env,
      PROJECT_PATH: projectRelative,
      ACTIVE_PROJECT_PATH: projectRelative,
      PROJECT_SCOPE: f.projectRelative.split('/')[2],
      IS_DURABLE_PROJECT: String(!f.projectRelative.includes('/local/')),
      SKILL_DIR: fileURLToPath(new URL('..', import.meta.url)),
      COMPLETE_SKILL_DIR: fileURLToPath(new URL('..', import.meta.url)),
      COMPLETION_BRANCH_SCRIPT: script,
      AUTO_FOLLOWUP_AUTHORITY_SCRIPT: join(
        autoSkillRoot,
        'scripts/resolve-followup-authority.mjs',
      ),
      COMPLETION_FOLLOWUP_AUTHORITIES_JSON: JSON.stringify(authorities),
      CLOSEOUT_CHECK_ARGS: '',
      TMP_BODY: body,
      P02_GH_PR: JSON.stringify({
        ...JSON.parse(f.env.P02_GH_PR),
        state: prState,
      }),
      P02_GH_FOLLOWUPS: JSON.stringify(followups),
      P02_CREATE_PR_URL: createdUrl,
      NEW_FOLLOWUP_CREATED: 'true', // simulate a previous batch member's result
      OAT_AUTONOMOUS: '1',
      PR_ON_COMPLETE: 'true',
    },
  });
}

test('complete-auto merged composition publishes once under existing authority and reuses its follow-up', () => {
  const f = fixture('shared', [], 'quick');
  try {
    // Pre-fix complete-auto Step 5 at 47d83407 forced this decision and supplied
    // no authority. Execute its actual false answer against the core helper.
    const old = spawnSync(
      'bash',
      [
        '-c',
        'SHOULD_OPEN_PR=false; printf "%s|%s" "$SHOULD_OPEN_PR" "${COMPLETION_FOLLOWUP_AUTHORITY:-}"',
      ],
      { cwd: f.repo, env: f.env, encoding: 'utf8' },
    );
    assert.equal(old.stdout, 'false|');
    refused(f.invoke(['--authority', '']), 'E_FOLLOWUP_AUTHORITY');
    const authorities = [
      {
        projectPath: f.projectRelative,
        originalPrUrl: originalUrl,
        source:
          'Existing task: prepare and publish this project bookkeeping PR',
      },
    ];
    const result = autoComposition(f, { authorities });
    assert.equal(result.status, 0, result.stderr);
    const publishedCalls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.equal(
      publishedCalls.filter((args) => args[1] === 'create').length,
      1,
      'authorized merged completion must publish its separate follow-up',
    );

    assert.match(result.stdout, /AUTO_RESULT:true\|Existing task:/);
    assert.match(result.stdout, /pull\/18\|oat\/complete-pr-17-/);
    const branch = f.git('branch', '--show-current');
    assert.equal(f.git('merge-base', f.base, 'HEAD'), f.base);
    assert.deepEqual(
      f.git('diff', '--name-only', `${f.base}..HEAD`).split('\n'),
      [`${f.projectRelative}/summary.md`],
    );
    assert.equal(f.git('rev-parse', '@{u}'), f.git('rev-parse', 'HEAD'));
    const reused = autoComposition(f, {
      authorities,
      publish: false,
      followups: [
        {
          url: 'https://github.com/example/project/pull/18',
          state: 'OPEN',
          headRefName: branch,
          baseRefName: 'release',
        },
      ],
    });
    assert.equal(reused.status, 0, reused.stderr);
    assert.match(reused.stdout, /AUTO_NEW_CREATED:false/);
    // Run the same core preparation and Step 11 without another lifecycle
    // write/commit: the first completion is already durable on this branch.
    const helper = success(f.invoke());
    const core = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
    const create = core
      .slice(
        core.indexOf('### Step 11: Open PR'),
        core.indexOf('### Step 11.5:'),
      )
      .match(/```bash\n([\s\S]*?)\n```/)[1];
    const retry = spawnSync('bash', ['-c', create], {
      cwd: f.repo,
      encoding: 'utf8',
      env: {
        ...f.env,
        COMPLETION_FOLLOWUP: 'true',
        BASE_BRANCH: 'release',
        ACTIVE_PROJECT_PATH: f.projectRelative,
        PROJECT_SCOPE: 'shared',
        ORIGINAL_PR_URL: originalUrl,
        COMPLETION_BRANCH_SCRIPT: script,
        COMPLETION_FOLLOWUP_AUTHORITY: authorities[0].source,
        TMP_BODY: join(f.temp, 'auto-body.md'),
        P02_GH_FOLLOWUPS: JSON.stringify([
          {
            url: 'https://github.com/example/project/pull/18',
            state: 'OPEN',
            headRefName: helper.branch,
            baseRefName: 'release',
          },
        ]),
      },
    });
    assert.equal(retry.status, 0, retry.stderr);
    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.equal(calls.filter((args) => args[1] === 'create').length, 1);
    assert.equal(calls.filter((args) => args[1] === 'edit').length, 0);
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
  } finally {
    f.cleanup();
  }
});

test('complete-auto missing/wrong-project authority stops at preflight before any completion write despite opt-in and PR preference', () => {
  const f = fixture('shared', [], 'quick');
  try {
    const head = f.git('rev-parse', 'HEAD');
    for (const authorities of [
      [],
      [
        {
          projectPath: '.oat/projects/shared/other',
          originalPrUrl: originalUrl,
          source: 'Other project only',
        },
      ],
      [
        {
          projectPath: f.projectRelative,
          originalPrUrl: 'https://github.com/example/project/pull/99',
          source: 'Other original PR only',
        },
      ],
    ]) {
      const result = autoComposition(f, { authorities });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /E_AUTO_FOLLOWUP_AUTHORITY/);
      assert.match(result.stderr, /preflight:8/);
      assert.equal(f.git('rev-parse', 'HEAD'), head);
      assert.equal(f.git('status', '--porcelain'), '');
      assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
    }
    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.ok(
      calls.every((args) => !['create', 'edit', 'list'].includes(args[1])),
    );
  } finally {
    f.cleanup();
  }
});

test('complete-auto open and absent-PR controls keep their existing publication decisions', () => {
  const f = fixture('shared', [], 'quick');
  try {
    const before = f.git('rev-parse', 'HEAD');
    const open = autoComposition(f, { prState: 'OPEN' });
    assert.equal(open.status, 0, open.stderr);
    assert.match(open.stdout, /AUTO_NEW_CREATED:false/);
    assert.match(open.stdout, /AUTO_RESULT:false\|\|\|/);
    assert.equal(f.git('rev-parse', 'HEAD'), before);
    const noPr = autoComposition(f, { noPr: true });
    assert.equal(noPr.status, 1, noPr.stderr);
    assert.match(noPr.stderr, /preflight:4/);
    assert.equal(f.git('rev-parse', 'HEAD'), before);
    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.equal(calls.filter((args) => args[1] === 'create').length, 0);
    assert.ok(calls.every((args) => args[2] !== 'null'));
  } finally {
    f.cleanup();
  }
});

test('complete-auto batch authorizes each requested member independently and preserves pushed follow-ups between members', () => {
  const f = fixture('shared', ['second', 'deferred'], 'quick');
  try {
    const second = '.oat/projects/shared/second';
    const deferred = '.oat/projects/shared/deferred';
    const authorities = [f.projectRelative, second].map((projectPath) => ({
      projectPath,
      originalPrUrl: originalUrl,
      source: `Existing program authority for ${projectPath}: prepare and publish bookkeeping`,
    }));
    const first = autoComposition(f, { authorities, returnToBase: true });
    assert.equal(first.status, 0, first.stderr);
    assert.equal(f.git('branch', '--show-current'), '');
    assert.equal(f.git('rev-parse', 'HEAD'), f.base);
    const refusedMember = autoComposition(f, {
      authorities,
      projectRelative: deferred,
    });
    assert.equal(refusedMember.status, 1, refusedMember.stderr);
    assert.match(refusedMember.stderr, /E_AUTO_FOLLOWUP_AUTHORITY/);
    const next = autoComposition(f, {
      authorities,
      projectRelative: second,
      returnToBase: true,
      createdUrl: 'https://github.com/example/project/pull/19',
    });
    assert.equal(next.status, 0, next.stderr);
    assert.equal(f.git('rev-parse', 'HEAD'), f.base);
    const branches = f
      .git(
        'for-each-ref',
        '--format=%(refname:short)',
        'refs/heads/oat/complete-pr-*',
      )
      .split('\n');
    assert.equal(branches.length, 2);
    const changed = branches
      .map((branch) => {
        assert.equal(
          f.git('rev-parse', `${branch}@{upstream}`),
          f.git('rev-parse', branch),
        );
        return f.git('diff', '--name-only', `${f.base}..${branch}`);
      })
      .sort();
    assert.deepEqual(
      changed,
      [`${f.projectRelative}/summary.md`, `${second}/summary.md`].sort(),
    );
    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.equal(calls.filter((args) => args[1] === 'create').length, 2);
    assert.equal(calls.filter((args) => args[1] === 'edit').length, 0);
    for (const project of [f.projectRelative, second, deferred])
      assert.equal(
        readFileSync(join(f.repo, project, 'state.md'), 'utf8'),
        f.state,
      );
  } finally {
    f.cleanup();
  }
});

test('complete-auto preflights all batch members before resetting each completion publication result', () => {
  const f = fixture('shared', ['second'], 'quick');
  try {
    const auto = readFileSync(join(autoSkillRoot, 'SKILL.md'), 'utf8');
    const core = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
    const preflight = auto
      .slice(
        auto.indexOf('#### PR-merge precondition'),
        auto.indexOf('#### Answer table'),
      )
      .match(/```bash\n([\s\S]*?)\n```/)[1];
    const start =
      auto
        .slice(auto.indexOf('### Step 5:'), auto.indexOf('### Batch Mode'))
        .match(/```bash\n([\s\S]*?)\n```/)?.[1] ?? '';
    const sync = core
      .slice(core.indexOf('### Step 11.5:'))
      .match(/```bash\n([\s\S]*?)\n```/)[1];
    writeFileSync(
      join(f.temp, 'bin', 'oat'),
      `#!/bin/sh\nexec '${process.execPath}' '${cli}' "$@"\n`,
      { mode: 0o755 },
    );
    const members = [f.projectRelative, '.oat/projects/shared/second'];
    const result = spawnSync(
      'bash',
      [
        '-c',
        [
          // The documented batch has two stages: all preflights, then completions
          // in the same shell. Previous tests isolated each member in a new shell.
          ...members.map((member) => `PROJECT_PATH='${member}'\n${preflight}`),
          // Completion preparation establishes the follow-up fields after the
          // read-only original-PR observations have cleared them.
          'COMPLETION_FOLLOWUP=true; FOLLOWUP_PR_STATUS=open',
          `PROJECT_PATH='${members[0]}'`,
          start,
          // Step 11's successful creation result (publication itself has a real
          // Git/gh-boundary probe above); Step 11.5 must skip this new PR's sync.
          'NEW_FOLLOWUP_CREATED=true',
          sync,
          'printf "first:%s\\n" "$SHOULD_SYNC_PR"',
          `PROJECT_PATH='${members[1]}'`,
          start,
          sync,
          'printf "second:%s\\n" "$SHOULD_SYNC_PR"',
        ].join('\n'),
      ],
      {
        cwd: f.repo,
        encoding: 'utf8',
        env: {
          ...f.env,
          COMPLETE_SKILL_DIR: fileURLToPath(new URL('..', import.meta.url)),
          AUTO_FOLLOWUP_AUTHORITY_SCRIPT: join(
            autoSkillRoot,
            'scripts/resolve-followup-authority.mjs',
          ),
          COMPLETION_FOLLOWUP_AUTHORITIES_JSON: JSON.stringify(
            members.map((projectPath) => ({
              projectPath,
              originalPrUrl: originalUrl,
              source: 'Existing task covers both bookkeeping PRs',
            })),
          ),
          PROJECT_SCOPE: 'shared',
          IS_DURABLE_PROJECT: 'true',
          SHOULD_ARCHIVE: 'true',
          COMPLETION_FOLLOWUP: 'true',
          FOLLOWUP_PR_STATUS: 'open',
          WAS_PR_OPEN_AT_START: 'false',
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /first:false/);
    assert.match(
      result.stdout,
      /second:true/,
      'reused second follow-up must sync after the first creates one',
    );
  } finally {
    f.cleanup();
  }
});

test('local merged completion preserves its branch without authority or follow-up publication', () => {
  const f = fixture('local', [], 'quick');
  try {
    const head = f.git('rev-parse', 'HEAD');
    const prepared = success(f.invoke(['--authority', '']));
    assert.equal(prepared.followup, false);
    assert.equal(prepared.observedStatus, 'merged');
    assert.equal(prepared.originalPrUrl, originalUrl);
    assert.ok(prepared.observedAt);
    const automatic = autoComposition(f);
    assert.equal(automatic.status, 0, automatic.stderr);
    assert.match(automatic.stdout, /AUTO_RESULT:false\|\|\|/);
    assert.equal(f.git('branch', '--show-current'), 'feature');
    assert.equal(f.git('rev-parse', 'HEAD'), head);
    assert.equal(readFileSync(join(f.project, 'state.md'), 'utf8'), f.state);
    const calls = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.ok(calls.every((args) => args[0] === 'pr' && args[1] === 'view'));
    assert.equal(
      f.git('for-each-ref', '--format=%(refname)', 'refs/remotes/origin/oat/'),
      '',
    );
  } finally {
    f.cleanup();
  }
});
