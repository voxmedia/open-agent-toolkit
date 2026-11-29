import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createProjectLaneCommand } from '@commands/project/lane/index';
import { LANE_STATES, WAITING_ON_KINDS } from '@commands/project/lane/ledger';
import { createProjectLogAppendCommand } from '@commands/project/log/append';
import { scaffoldProject } from '@commands/project/new/scaffold';
import { createTemplateCommand } from '@commands/template/index';
import { runTemplateResolve } from '@commands/template/resolve';
import { CliError } from '@errors/cli-error';
import { resolveAssetsRoot } from '@fs/assets';
import { initMainRepo, runOat } from '@test-support/run-oat';
import type { Command } from 'commander';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '../../../../../../..');
const TEMPLATES_DIR = join(REPO_ROOT, '.oat', 'templates');
const SKILL_DIR = join(REPO_ROOT, '.agents', 'skills', 'oat-project-freestyle');

/**
 * The project `AGENTS.md` sections OAT owns. Later milestones add sections
 * keyed on these headings, so renaming one is a contract change.
 */
const AGENTS_HEADINGS = [
  'Project files',
  'Single writer',
  'Where records live',
  'Decisions and memories',
  'Orchestrator branch',
  'Linked projects',
  'Working with lanes',
  'Records commands',
  'Shaping and reshaping',
  'Closing the project',
] as const;

/** The lane self-test, verbatim from the brief's Orchestrator branch decision. */
const LANE_SELF_TEST =
  "You are a lane if your brief says so, wherever you run. If `oat_orchestrator_branch` is empty or absent, the project is unclaimed: the session designated as its orchestrator runs `oat project orchestrator set` before shaping or writing records. Once it is claimed, if your branch isn't `oat_orchestrator_branch`, you are a lane even with no brief. Lanes don't write project records.";

/** The shaping topics, in order, then the two fixed `shape.md` sections. */
const SHAPING_TOPICS = [
  'Goal',
  'Brainstorm or discovery',
  'Documents',
  'Execution',
  'Reviews',
  'Commits, PRs and merges',
  'User involvement',
  'Reshape checkpoints',
] as const;
const SHAPE_HEADINGS = [...SHAPING_TOPICS, 'Project log', 'Undecided'];

/** The sections of the scaffolded decisions.md and memories.md, in order. */
const DECISIONS_HEADINGS = ['Live', 'Superseded'] as const;
const MEMORIES_HEADINGS = ['User preferences', 'Gotchas', 'Context'] as const;

/** The project AGENTS.md first line: the resume order. */
const AGENTS_FIRST_LINE =
  'Read `shape.md`, then the `## Live` section of `decisions.md`, then `memories.md` in this folder before acting: they hold how this project runs, what it has decided and what to keep in mind.';

/** The templates the kickoff reference offers as document starting points. */
const KICKOFF_TEMPLATES = [
  'plan-brief',
  'plan-lite',
  'discovery',
  'spec',
  'design',
  'plan',
  'implementation',
  'implementation-brief',
] as const;

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function h2Headings(content: string): string[] {
  return [...content.matchAll(/^## (.+?)\s*$/gm)].map(
    (match) => match[1] as string,
  );
}

function skillFiles(): Record<string, string> {
  return {
    'SKILL.md': read(join(SKILL_DIR, 'SKILL.md')),
    'references/kickoff.md': read(join(SKILL_DIR, 'references', 'kickoff.md')),
    'references/reshape.md': read(join(SKILL_DIR, 'references', 'reshape.md')),
  };
}

function documentStartingPoints(kickoff: string): string[] {
  const start = kickoff.indexOf('#### Document Starting Points');
  expect(start, 'kickoff has a Document Starting Points table').toBeGreaterThan(
    0,
  );
  const end = kickoff.indexOf('\n#', start + 1);
  return kickoff
    .slice(start, end)
    .split('\n')
    .map((line) => /^\|\s*`([^`]+)`\s*\|/.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);
}

describe('freestyle project AGENTS.md and shape.md contract', () => {
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const shape = read(join(TEMPLATES_DIR, 'shape.md'));

  it('pins the project AGENTS.md headings and its resume-order first line', () => {
    expect(h2Headings(agents)).toEqual([...AGENTS_HEADINGS]);
    const body = agents.replace(/^---\n[\s\S]*?\n---\n+/, '');
    expect(body.split('\n')[0]).toBe(AGENTS_FIRST_LINE);
    expect(body).toMatch(/^# Freestyle project: \{Project Name\}$/m);
  });

  it('pins the shape.md headings: every shaping topic in order, then Project log and Undecided', () => {
    expect(h2Headings(shape)).toEqual(SHAPE_HEADINGS);
    expect(shape).toMatch(/^\*\*Last shaped:\*\* not yet shaped$/m);
  });

  it('walks the shaping topics in the same order as the shape.md template', () => {
    const kickoff = skillFiles()['references/kickoff.md'];
    const sections = [...kickoff.matchAll(/^Section: `## (.+?)`\./gm)].map(
      (match) => match[1],
    );
    expect(sections).toEqual([...SHAPING_TOPICS]);
  });

  it('names only headings the scaffolded files or the starting-point templates carry', () => {
    // The adaptation rules name lifecycle sections of the starting-point
    // templates (for example `## Parallelism`) to strip from a copy.
    const known = new Set([
      ...h2Headings(agents),
      ...h2Headings(shape),
      ...DECISIONS_HEADINGS,
      ...MEMORIES_HEADINGS,
      ...KICKOFF_TEMPLATES.flatMap((name) =>
        h2Headings(read(join(TEMPLATES_DIR, `${name}.md`))),
      ),
    ]);
    for (const [file, content] of Object.entries(skillFiles())) {
      for (const match of content.matchAll(/`## ([^`]+)`/g)) {
        expect(
          known.has(match[1] as string),
          `${file} names ## ${match[1]}`,
        ).toBe(true);
      }
    }
  });

  it('shares the scaffold markers between the templates and the skill', () => {
    const { 'SKILL.md': skill, 'references/kickoff.md': kickoff } =
      skillFiles();
    for (const marker of ['_Not yet shaped._', '**Last shaped:**']) {
      expect(shape, `shape.md carries ${marker}`).toContain(marker);
      expect(skill, `SKILL.md names ${marker}`).toContain(marker);
      expect(kickoff, `kickoff names ${marker}`).toContain(marker);
    }
  });

  it('points AGENTS.md and the skill at references that exist', () => {
    expect(agents).toContain('`oat-project-freestyle`');
    expect(agents).toContain('`references/reshape.md`');
    const skill = skillFiles()['SKILL.md'];
    for (const reference of [
      'references/kickoff.md',
      'references/reshape.md',
    ]) {
      expect(skill).toContain(`\`${reference}\``);
      expect(existsSync(join(SKILL_DIR, reference)), reference).toBe(true);
    }
  });
});

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function h2Section(content: string, heading: string): string {
  const start = content.indexOf(`\n## ${heading}\n`);
  expect(start, `section ## ${heading}`).toBeGreaterThanOrEqual(0);
  const next = content.indexOf('\n## ', start + heading.length + 4);
  return content.slice(start, next === -1 ? undefined : next);
}

describe('freestyle creation and record audiences (p13)', () => {
  const skill = oneLine(read(join(SKILL_DIR, 'SKILL.md')));
  const agents = oneLine(read(join(TEMPLATES_DIR, 'project-agents.md')));
  const shape = oneLine(read(join(TEMPLATES_DIR, 'shape.md')));
  const kickoff = oneLine(read(join(SKILL_DIR, 'references/kickoff.md')));

  it('states creation side effects on every required surface and in the completion checklist', () => {
    const creation =
      "A shared project's creation commits its scaffold unless `--no-commit` is passed. Synced creation publishes its initial ref and writes its pointer, committing the pointer on the code branch unless `--no-commit` is passed. `--no-commit` does not stop the synced publish. Nothing else is committed or pushed until commits are shaped.";
    for (const surface of [skill, agents, shape, kickoff])
      expect(surface).toContain(creation);
    expect(skill.slice(skill.indexOf('## Success Criteria'))).toContain(
      creation,
    );
  });

  it('places the scope notice before the scaffold call and continues after showing a dirty tree', () => {
    const notice = skill.indexOf(
      'Before running `oat project new`, tell the user who can read the records',
    );
    expect(notice).toBeGreaterThan(0);
    expect(notice).toBeLessThan(skill.indexOf('SCAFFOLD=$(oat project new'));
    expect(skill).toContain(
      'synced means everyone who can read `origin`, from creation; shared means everyone who can read the branch once pushed; local means the records stay in this checkout.',
    );
    expect(skill).toContain('Continue after showing a dirty tree.');
    expect(skill).toContain(
      'If the CLI needs to repair `.gitignore` and refuses, follow its error before retrying.',
    );
    expect(agents).toContain(
      'Write all records, including ledger free text, for their audience: everyone who can read `origin` from creation in synced scope; everyone who can read the branch once pushed in shared scope; this checkout only in local scope.',
    );
  });
});

describe('freestyle orchestrator branch and linked projects guidance (p05)', () => {
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));

  it('carries the lane self-test verbatim in the Orchestrator branch section', () => {
    const section = oneLine(h2Section(agents, 'Orchestrator branch'));
    expect(section).toContain(LANE_SELF_TEST);
    for (const command of [
      '`oat project orchestrator set`',
      '`--replace`',
      '`oat project new --link-to`',
      '`oat project linked add`',
      '`oat project linked ack`',
    ]) {
      expect(section, command).toContain(command);
    }
  });

  it('tells the parent to create, save and acknowledge links, and the child never to write the parent', () => {
    const section = oneLine(h2Section(agents, 'Linked projects'));
    expect(section).toContain(
      '`oat project new <child> --mode freestyle --link-to <parent> --purpose "<one line>"`',
    );
    expect(section).toContain('`oat project linked add <child>');
    expect(section).toContain('After every merge and on resume');
    expect(section).toContain('`oat project linked ack <child>`');
    expect(section).toContain("The child never writes the parent's records.");
    expect(section).toContain(
      'claims the child with `oat project orchestrator set --project <child>` on its own branch',
    );
    const writer = oneLine(h2Section(agents, 'Single writer'));
    expect(writer).toContain('`linked-projects.md`');
    expect(writer).toContain("a linked project never writes another project's");
  });

  it('claims before shaping and opens a linked child with adopt-or-new in the kickoff reference', () => {
    const { 'SKILL.md': skill, 'references/kickoff.md': kickoff } =
      skillFiles();
    const before = oneLine(between(kickoff, '## Before Shaping', '## Topics'));
    expect(before).toContain(
      '`oat project orchestrator set --project "{project-path}"`',
    );
    expect(before).toContain('this session is a lane. Stop');
    expect(before).toContain(
      "the first question is whether to adopt the parent's shape or define a new one",
    );
    expect(before).toContain('run `oat project pull <parent>` first');
    expect(before).toContain(
      "When the parent is not listed in this checkout (a local parent lives only in its own checkout), ask the user for the path to the parent's `shape.md`, or define a new shape.",
    );
    expect(before).toContain('reset `## Goal` to `_Not yet shaped._`');
    expect(before).toContain("never the parent's files");
    expect(before).toContain(
      "`**Adopted from:** <parent>, last shaped <the parent's Last shaped: date>; adopted sections not yet confirmed.`",
    );
    expect(before).toContain(
      'ask once whether any adopted section should differ',
    );
    // The claim precedes every write in SKILL.md Step 2, the refresh included.
    const step2 = between(skill, '### Step 2', '### Step 3');
    expect(step2.indexOf('**Claim first.**')).toBeGreaterThan(-1);
    expect(step2.indexOf('**Claim first.**')).toBeLessThan(
      step2.indexOf('**Refresh an older `AGENTS.md`.**'),
    );
  });

  describe("refreshes an older project's AGENTS.md from the current template", () => {
    function refreshBlock(): string {
      const section = between(
        skillFiles()['SKILL.md'],
        '**Refresh an older `AGENTS.md`.**',
        'Then determine:',
      );
      const body = /```bash\n([\s\S]*?)```/.exec(section)?.[1];
      expect(body, 'the refresh step has a bash block').toBeDefined();
      return body as string;
    }

    async function scaffolded(root: string): Promise<string> {
      // The real consumer: what `oat project new` writes from the repository
      // template tier.
      mkdirSync(join(root, '.oat', 'templates'), { recursive: true });
      for (const name of [
        'state-freestyle.md',
        'project-agents.md',
        'shape.md',
        'decisions.md',
        'memories.md',
      ]) {
        writeFileSync(
          join(root, '.oat', 'templates', name),
          read(join(TEMPLATES_DIR, name)),
        );
      }
      const result = await scaffoldProject(
        {
          repoRoot: root,
          projectName: 'older',
          mode: 'freestyle',
          scope: 'shared',
          home: join(root, 'home'),
          refreshDashboard: false,
          setActive: false,
        },
        {
          resolveDefaultScope: async () => ({
            scope: 'shared',
            source: 'shared',
          }),
        },
      );
      return join(root, result.projectPath);
    }

    function run(
      root: string,
      projectPath: string,
      resolveExit = 0,
    ): { status: number | null; stdout: string; stderr: string } {
      const bin = join(root, 'bin');
      mkdirSync(bin, { recursive: true });
      // `oat template resolve <name> --output <path>` copies the template raw.
      writeFileSync(
        join(bin, 'oat'),
        [
          '#!/bin/bash',
          `[ "$1 $2" = "template resolve" ] || exit 9`,
          `[ "${resolveExit}" = 0 ] || exit ${resolveExit}`,
          `cp "${join(TEMPLATES_DIR, 'project-agents.md')}" "$5"`,
          '',
        ].join('\n'),
      );
      chmodSync(join(bin, 'oat'), 0o755);
      const result = spawnSync(
        '/bin/bash',
        ['-c', `PROJECT_PATH="${projectPath}"\n${refreshBlock()}`],
        {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
        },
      );
      return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }

    const roots: string[] = [];
    afterEach(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
      roots.length = 0;
    });

    function tempRoot(): string {
      const root = mkdtempSync(join(tmpdir(), 'oat-freestyle-refresh-'));
      roots.push(root);
      return root;
    }

    it('replaces an AGENTS.md that lacks the m02 sections with exactly what the scaffold writes', async () => {
      const root = tempRoot();
      const project = await scaffolded(root);
      const current = readFileSync(join(project, 'AGENTS.md'), 'utf8');
      // An m01-era file: the same OAT text without the two m02 sections.
      const older =
        current.slice(0, current.indexOf('\n## Orchestrator branch\n')) +
        current.slice(current.indexOf('\n## Records commands\n'));
      expect(older).not.toContain('## Linked projects');
      writeFileSync(join(project, 'AGENTS.md'), older);

      const result = run(root, project);
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('## Orchestrator branch');
      expect(result.stdout).toContain('## Linked projects');
      expect(readFileSync(join(project, 'AGENTS.md'), 'utf8')).toBe(current);
    });

    it('refreshes the captured m03 template because Working with lanes is missing', async () => {
      const root = tempRoot();
      const project = await scaffolded(root);
      const current = read(join(project, 'AGENTS.md'));
      const older = read(
        join(import.meta.dirname, 'fixtures', 'project-agents-m03.md'),
      );
      expect(h2Headings(older)).not.toContain('Working with lanes');
      for (const heading of [
        'Dispatch',
        'Lane brief',
        'Lane reports',
        'Lane placement',
      ]) {
        expect(h2Headings(older)).toContain(heading);
      }
      writeFileSync(join(project, 'AGENTS.md'), older);
      const result = run(root, project);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('## Working with lanes');
      expect(read(join(project, 'AGENTS.md'))).toBe(current);
    });

    it('leaves a current AGENTS.md untouched and silent', async () => {
      const root = tempRoot();
      const project = await scaffolded(root);
      const current = readFileSync(join(project, 'AGENTS.md'), 'utf8');
      const result = run(root, project);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
      expect(readFileSync(join(project, 'AGENTS.md'), 'utf8')).toBe(current);
    });

    it('stops and leaves the file when the template does not resolve', async () => {
      const root = tempRoot();
      const project = await scaffolded(root);
      writeFileSync(join(project, 'AGENTS.md'), 'older\n');
      const result = run(root, project, 3);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        'could not resolve the project-agents template',
      );
      expect(readFileSync(join(project, 'AGENTS.md'), 'utf8')).toBe('older\n');
    });
  });
});

function between(content: string, start: string, end: string): string {
  const from = content.indexOf(start);
  expect(from, `finds ${start}`).toBeGreaterThanOrEqual(0);
  const to = content.indexOf(end, from + start.length);
  expect(to, `finds ${end} after ${start}`).toBeGreaterThan(from);
  return content.slice(from, to);
}

describe('freestyle resume and review rules', () => {
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const shape = read(join(TEMPLATES_DIR, 'shape.md'));

  it('makes a resumed project the active project before shaping or a brainstorm detour', () => {
    const { 'SKILL.md': skill, 'references/kickoff.md': kickoff } =
      skillFiles();
    const resume = between(skill, '**Resume.**', '**Another mode.**');
    const lines = [
      'PROJECT_PATH="{project-path}"',
      'oat config set activeProject "$PROJECT_PATH" || {',
      'ACTIVE_PATH=$(oat config get activeProject 2>/dev/null || true)',
    ];
    const offsets = lines.map((line) => resume.indexOf(line));
    expect(
      offsets.every((offset) => offset >= 0),
      'resume sets PROJECT_PATH',
    ).toBe(true);
    expect([...offsets].sort((x, y) => x - y)).toEqual(offsets);
    expect(resume).toContain('`oat-brainstorm`');
    expect(skill.indexOf('**Resume.**')).toBeLessThan(
      skill.indexOf('### Step 2'),
    );
    const detour = between(
      kickoff,
      '**Brainstorm with `oat-brainstorm`.** Before handing off:',
      'Record in this section:',
    );
    expect(detour).toContain('`oat config get activeProject`');
  });

  describe('stops when the active-project pointer does not name the project (m01 H4)', () => {
    // Runs Step 1's resume and create blocks against a stub `oat`, so a
    // failed pointer write, a failed scaffold, or a stale pointer is seen to
    // stop the run instead of shaping against the previous project.
    function block(start: string, end: string): string {
      const section = between(skillFiles()['SKILL.md'], start, end);
      const body = /```bash\n([\s\S]*?)```/.exec(section)?.[1];
      expect(body, `${start} has a bash block`).toBeDefined();
      return body as string;
    }

    function run(
      script: string,
      env: Record<string, string>,
      subdir = '',
    ): { status: number | null; stdout: string; stderr: string } {
      const root = mkdtempSync(join(tmpdir(), 'oat-freestyle-pointer-'));
      try {
        for (const name of ['new-one', 'old-one', 'quo"te']) {
          mkdirSync(join(root, '.oat/projects/shared', name), {
            recursive: true,
          });
          writeFileSync(
            join(root, '.oat/projects/shared', name, 'state.md'),
            '---\noat_workflow_mode: freestyle\n---\n',
          );
        }
        const bin = join(root, 'bin');
        mkdirSync(bin);
        writeFileSync(
          join(bin, 'oat'),
          [
            '#!/bin/bash',
            'case "$1 $2" in',
            '  "config set") exit "${STUB_SET_EXIT:-0}" ;;',
            '  "config get") printf \'%s\\n\' "$STUB_GET" ;;',
            '  "project new") printf \'%s\\n\' "$STUB_NEW_JSON"; exit "${STUB_NEW_EXIT:-0}" ;;',
            'esac',
            '',
          ].join('\n'),
        );
        chmodSync(join(bin, 'oat'), 0o755);
        mkdirSync(join(root, subdir), { recursive: true });
        const result = spawnSync(
          '/bin/bash',
          ['-c', `${script}\nprintf 'reached=%s\\n' "$PROJECT_PATH"`],
          {
            cwd: join(root, subdir),
            encoding: 'utf8',
            env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}` },
          },
        );
        return {
          status: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
        };
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }

    const NEW = '.oat/projects/shared/new-one';
    const OLD = '.oat/projects/shared/old-one';

    it('resume stops on a failed pointer write or a pointer naming another project', () => {
      const resume = block('**Resume.**', '**Another mode.**').replaceAll(
        '{project-path}',
        NEW,
      );
      // A failed write stops even when the pointer happens to name the
      // project already, so only the write's own exit code can stop it.
      const failedWrite = run(resume, { STUB_SET_EXIT: '1', STUB_GET: NEW });
      expect(failedWrite.stderr).toContain('could not make');
      expect(failedWrite.status).toBe(1);
      expect(failedWrite.stdout).not.toContain('reached=');
      const stale = run(resume, { STUB_GET: OLD });
      expect(stale.stderr).toContain(`the active project is '${OLD}'`);
      expect(stale.status).toBe(1);
      expect(stale.stdout).not.toContain('reached=');
      const ok = run(resume, { STUB_GET: NEW });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain(`reached=${NEW}`);
    });

    it('resume stops when neither directory resolves, and still passes at the repository root (m01 I-2)', () => {
      const resume = block('**Resume.**', '**Another mode.**').replaceAll(
        '{project-path}',
        NEW,
      );
      // From a subdirectory the repo-relative paths resolve nowhere; two
      // failed lookups must not compare equal.
      const fromSubdir = run(resume, { STUB_GET: NEW }, 'src');
      expect(fromSubdir.stderr, 'subdirectory: stop message').toContain(
        `the active project is '${NEW}'`,
      );
      expect(fromSubdir.status, 'subdirectory: stops').toBe(1);
      expect(fromSubdir.stdout).not.toContain('reached=');
      const MISSING = '.oat/projects/shared/missing';
      const missing = run(resume.replaceAll(NEW, MISSING), {
        STUB_GET: MISSING,
      });
      expect(missing.status, 'missing on both sides: stops').toBe(1);
      expect(missing.stdout).not.toContain('reached=');
      const atRoot = run(resume, { STUB_GET: NEW });
      expect(atRoot.status, 'repository root: continues').toBe(0);
      expect(atRoot.stdout).toContain(`reached=${NEW}`);
    });

    it('create stops on a failed scaffold and uses the path the scaffold reports', () => {
      const create = block('**Create.**', '### Step 2')
        .replaceAll('{project-name}', 'new-one')
        .replaceAll('{scope}', 'shared');
      const reported = `{\n  "status": "ok",\n  "projectPath": "${NEW}"\n}`;
      // A failed scaffold stops even when its output names a usable path and
      // the pointer, so only the scaffold's own exit code can stop it.
      const failed = run(create, {
        STUB_NEW_EXIT: '1',
        STUB_NEW_JSON: reported,
        STUB_GET: NEW,
      });
      expect(failed.stderr).toContain('oat project new failed');
      expect(failed.status).toBe(1);
      expect(failed.stdout).not.toContain('reached=');
      // The pointer was not repointed: re-reading it would name old-one.
      const stale = run(create, { STUB_NEW_JSON: reported, STUB_GET: OLD });
      expect(stale.stderr).toContain(`the active project is '${OLD}'`);
      expect(stale.status).toBe(1);
      expect(stale.stdout).not.toContain('reached=');
      const ok = run(create, { STUB_NEW_JSON: reported, STUB_GET: NEW });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain(`reached=${NEW}`);
      // The reported path is decoded as JSON, so a `"` in it survives.
      const QUOTED = '.oat/projects/shared/quo"te';
      const quoted = run(create, {
        STUB_NEW_JSON: JSON.stringify({ status: 'ok', projectPath: QUOTED }),
        STUB_GET: QUOTED,
      });
      expect(quoted.stderr).toBe('');
      expect(quoted.status).toBe(0);
      expect(quoted.stdout).toContain(`reached=${QUOTED}`);
    });
  });

  it('asks the adopted-sections question before declaring an adopted shape complete', () => {
    const routing = oneLine(
      between(
        skillFiles()['SKILL.md'],
        'Then choose what to load:',
        'Report what you found before asking anything',
      ),
    );
    const marker = routing.indexOf(
      'the `**Adopted from:**` line still says `adopted sections not yet confirmed` → read `references/kickoff.md`, ask its Before Shaping step 2 question whether any adopted section should differ',
    );
    expect(marker, 'routes the unconfirmed marker').toBeGreaterThan(-1);
    expect(marker).toBeLessThan(
      routing.indexOf('Otherwise report that the shape is complete'),
    );
  });

  it('checks the same reshape triggers on every resume in SKILL.md and reshape.md', () => {
    const { 'SKILL.md': skill, 'references/reshape.md': reshape } =
      skillFiles();
    const step2 = between(skill, '### Step 2', '### Step 3');
    for (const text of [step2, reshape].map((part) =>
      part.replace(/\s+/g, ' '),
    )) {
      const rule = text.slice(
        text.indexOf('triggers to check on every resume'),
      );
      expect(rule.length, 'names the resume trigger check').toBeGreaterThan(
        'triggers to check on every resume'.length,
      );
      const sentence = rule.slice(0, rule.indexOf('.') + 1);
      expect(sentence).toMatch(/checkpoints/);
      expect(sentence).toMatch(/Undecided/);
      expect(sentence).toMatch(/stopped working/);
    }
  });

  it('gives each reshape decision its own log idempotency identity', () => {
    const { 'references/reshape.md': reshape } = skillFiles();
    const blocks = [...reshape.matchAll(/```bash\n([\s\S]*?)```/g)].map(
      (match) => match[1] as string,
    );
    const mint = blocks.find((body) => body.includes('RESHAPE_ID='));
    const append = blocks.find((body) =>
      body.includes('oat project log append'),
    );
    expect(mint, 'a mint block').toBeDefined();
    expect(append, 'an append block').toBeDefined();
    // A retry re-runs the append block alone, so the append never re-mints.
    expect(append).not.toContain('RESHAPE_ID=');
    expect(append).toContain('--idempotency-key "$RESHAPE_ID"');
    const rule = reshape.replace(/\s+/g, ' ');
    expect(rule).toContain('Mint `RESHAPE_ID` once for this reshape decision');
    expect(rule).toContain(
      "reuse that same value only to retry this decision's append",
    );

    // Two decisions on the same topic within the same second still get two
    // identities: `date` is pinned, so only the minted suffix can differ.
    const root = mkdtempSync(join(tmpdir(), 'oat-freestyle-reshape-'));
    try {
      const bin = join(root, 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'date'), '#!/bin/bash\necho 20261122T010203Z\n');
      chmodSync(join(bin, 'date'), 0o755);
      const mintOnce = (): string => {
        const result = spawnSync(
          '/bin/bash',
          ['-c', (mint as string).replaceAll('{topic-slug}', 'review')],
          {
            encoding: 'utf8',
            env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
          },
        );
        expect(result.status).toBe(0);
        return result.stdout.trim();
      };
      const first = mintOnce();
      const second = mintOnce();
      expect(first).toMatch(/^reshape-20261122T010203Z-review-[0-9a-f]{8}$/);
      expect(second).toMatch(/^reshape-20261122T010203Z-review-[0-9a-f]{8}$/);
      expect(second).not.toBe(first);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('tells a resuming session what to do with a pending brainstorm result', () => {
    const { 'SKILL.md': skill, 'references/kickoff.md': kickoff } =
      skillFiles();
    const step2 = between(skill, '### Step 2', '### Step 3');
    const guard = between(kickoff, '## Shaping Guard', '## Topics');
    for (const text of [step2, guard]) {
      expect(text).toContain('`result: pending`');
      expect(text).toContain('`brainstorming/`');
      expect(text).toContain('resume the brainstorm');
    }
  });

  it('carries the review-mechanism re-check into the files read at review time', () => {
    const reviewsPrompt = between(
      shape,
      '## Reviews',
      '## Commits, PRs and merges',
    );
    expect(reviewsPrompt).toContain('re-check its mechanism');
    expect(reviewsPrompt).toContain('keep the intent');
    const shaping = agents.slice(agents.indexOf('## Shaping and reshaping'));
    expect(shaping).toContain('re-check its mechanism');
    expect(shaping).toContain("keep the review's intent");
  });

  it("names the skill's own reshape reference, not the project's references folder", () => {
    const shaping = agents.slice(agents.indexOf('## Shaping and reshaping'));
    expect(shaping).toContain(
      "the `oat-project-freestyle` skill's own `references/reshape.md`",
    );
    expect(shaping).toContain("not this project's `references/`");
  });
});

describe('freestyle kickoff document starting points', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  it('lists the agreed starting points', () => {
    expect(
      documentStartingPoints(skillFiles()['references/kickoff.md']),
    ).toEqual([...KICKOFF_TEMPLATES]);
  });

  it('flags the lifecycle convention lines of the starting points with its leftover check', () => {
    const kickoff = skillFiles()['references/kickoff.md'];
    const pattern =
      /grep -nE '([^']+)' "\{project-path\}\/\{document\}\.md"/.exec(
        kickoff,
      )?.[1];
    expect(pattern, 'kickoff carries the leftover grep').toBeDefined();
    const leftover = new RegExp(pattern as string);
    const conventionLines = KICKOFF_TEMPLATES.flatMap((name) =>
      read(join(TEMPLATES_DIR, `${name}.md`))
        .split('\n')
        .filter((line) =>
          /^\*\*(Commit Convention|Phase block grammar)/.test(line),
        )
        .map((line) => `${name}: ${line}`),
    );
    // plan-brief carries both lines and plan carries the commit convention.
    expect(conventionLines.length).toBeGreaterThanOrEqual(3);
    for (const line of conventionLines) {
      expect(leftover.test(line.slice(line.indexOf(': ') + 2)), line).toBe(
        true,
      );
    }
  });

  it.each(KICKOFF_TEMPLATES)(
    'resolves %s from the bundle with no repository or user tier',
    async (name) => {
      const cwd = await mkdtemp(join(tmpdir(), 'oat-freestyle-kickoff-'));
      const home = await mkdtemp(join(tmpdir(), 'oat-freestyle-kickoff-home-'));
      tempDirs.push(cwd, home);

      const result = await runTemplateResolve({
        name,
        cwd,
        home,
        resolveProjectRoot: async () => {
          throw new CliError('not a repository', 1);
        },
        resolveAssetsRoot,
      });

      expect(result).toMatchObject({ found: true, tier: 'bundle' });
    },
  );
});

describe('freestyle dispatch, lane reports and lane placement guidance (p07)', () => {
  const tempDirs: string[] = [];
  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const dispatch = oneLine(
    h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Dispatch'),
  );
  const reports = oneLine(
    h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Lane reports'),
  );
  const placement = oneLine(
    h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Lane placement'),
  );
  const laneBrief = oneLine(
    h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Lane brief'),
  );

  it('names every lane state and waiting-on kind lane set accepts', () => {
    for (const state of LANE_STATES) {
      expect(dispatch, state).toContain(`\`${state}\``);
    }
    expect(dispatch).toContain(`--waiting-on ${WAITING_ON_KINDS.join('|')}`);
  });

  /**
   * Each flag the sections name, with the command it belongs to: the command
   * named most recently before it (`oat project lane set` or `lane set`,
   * `oat project log append`, `oat template resolve`), and for a log flag the
   * entry types its sentence gives it (both when it names neither).
   */
  function namedFlags(): {
    flag: string;
    command: string;
    entryTypes: ('judgment' | 'structural')[];
  }[] {
    const text = [dispatch, laneBrief, reports, placement].join(' ');
    const pattern =
      /`(?:oat )?(?:project )?(lane set|log append|template resolve)\b|(--[a-z][a-z-]+)/g;
    const found = [];
    let command = '';
    for (const match of text.matchAll(pattern)) {
      if (match[1]) {
        command = match[1];
        continue;
      }
      const flag = match[2] as string;
      const index = match.index;
      const sentence = text.slice(
        text.lastIndexOf('. ', index) + 1,
        text.indexOf('. ', index) === -1
          ? undefined
          : text.indexOf('. ', index),
      );
      const typed = new RegExp(
        `\`${flag} <[^>]+>\` for a (judgment|structural) entry`,
      ).exec(sentence)?.[1] as 'judgment' | 'structural' | undefined;
      const entryTypes = typed
        ? [typed]
        : /structural/.test(sentence) && !/judgment/.test(sentence)
          ? (['structural'] as const)
          : (['judgment', 'structural'] as const);
      found.push({ flag, command, entryTypes: [...entryTypes] });
    }
    return found;
  }

  it('names only options the command each flag belongs to has', () => {
    const options = (command: { options: readonly { long?: string }[] }) =>
      new Set(command.options.map((option) => option.long));
    const accepted: Record<string, Set<string | undefined>> = {
      'lane set': options(
        createProjectLaneCommand().commands.find(
          (command) => command.name() === 'set',
        ) as Command,
      ),
      'log append': options(createProjectLogAppendCommand()),
      'template resolve': options(
        createTemplateCommand().commands.find(
          (command) => command.name() === 'resolve',
        ) as Command,
      ),
    };
    const named = namedFlags();
    expect(
      named.filter((entry) => entry.command === 'lane set').length,
    ).toBeGreaterThan(10);
    for (const { flag, command } of named) {
      expect(accepted[command]?.has(flag), `${command} ${flag}`).toBe(true);
    }
  });

  it('keys each log entry by a flag its own entry type accepts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oat-freestyle-log-flags-'));
    tempDirs.push(root);
    await initMainRepo(root);
    const created = await runOat(root, [
      'project',
      'new',
      'demo',
      '--mode',
      'freestyle',
      '--scope',
      'shared',
      '--with-project-log',
      '--no-dashboard',
      '--no-commit',
    ]);
    expect(created.exitCode, created.stderr).toBe(0);
    const base = {
      judgment: {
        '--type': 'worked-well',
        '--scope': 'project',
        '--area': 'lanes',
      },
      structural: {
        '--structural': undefined,
        '--producer': 'oat-project-freestyle',
        '--ref': 'u001',
      },
    } as const;
    const logFlags = namedFlags().filter(
      (entry) => entry.command === 'log append',
    );
    expect(logFlags.map((entry) => entry.flag)).toContain('--source');
    for (const { flag, entryTypes } of logFlags) {
      for (const entryType of entryTypes) {
        const fields: Record<string, string | undefined> = {
          ...base[entryType],
          [flag]: 'l01-d02',
          '--body': 'Accepted from lane report l01-d02.',
        };
        const args = Object.entries(fields).flatMap(([name, value]) =>
          value === undefined ? [name] : [name, value],
        );
        const result = await runOat(root, [
          'project',
          'log',
          'append',
          '--project',
          '.oat/projects/shared/demo',
          '--dry-run',
          ...args,
        ]);
        expect(
          result.exitCode,
          `${entryType} entry with ${flag}: ${result.stderr}`,
        ).toBe(0);
      }
    }
  });

  it('defines a dispatch, the steer and no-report cases, the brief contents and the resume reconcile', () => {
    expect(dispatch).toContain(
      'A dispatch is one request to a lane that ends in one report',
    );
    expect(dispatch).toContain('`--steer "<one line>"`');
    expect(dispatch).toContain('Wakes are notifications, not dispatches.');
    expect(dispatch).toContain(
      'An interrupted turn closes its dispatch with `--no-report`.',
    );
    expect(dispatch).toContain(
      '`oat template resolve lane-report --output <path>` and embed it whole',
    );
    expect(dispatch).toContain(
      'Each dispatch brief extends the standing lane brief (see Lane brief) instead of repeating its rules',
    );
    expect(
      oneLine(
        h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Lane brief'),
      ),
    ).toContain('the lane writes no project records');
    expect(oneLine(h2Section(agents, 'Working with lanes'))).toContain(
      'record what you find with `lane set` before any redispatch',
    );
  });

  it('files a report verbatim before acting, never edits it, and keys log entries by dispatch ID', () => {
    expect(reports).toContain('File it before acting on it');
    expect(reports).toContain(
      '`oat project lane set <lane> --report <file> --head <delivered head>`',
    );
    expect(reports).toContain('A filed report is never edited.');
    expect(reports).toContain(
      'In a repository whose commit hooks format Markdown, exclude `lane-reports/` from them so the committed report stays verbatim.',
    );
    expect(reports).toContain('keyed by the dispatch ID');
    expect(reports).toContain(
      'whose `--ref` is the update ID that `lane set` printed for the update recording the event; other ledger updates get no log entry',
    );
    expect(reports).toContain('Do not merge unreported commits unreviewed');
  });

  it('supports both placements and prescribes neither', () => {
    expect(placement).toContain('OAT supports both and prescribes neither');
    expect(placement).toContain('`shared-worktree`');
    expect(placement).toContain('`own-worktree`');
    expect(placement).toContain('the head-ahead check does not apply');
    expect(placement).toContain('(`oat internal commit-paths`)');
  });

  it('lists the ledger and reports as orchestrator-only records and lane set as guarded', () => {
    const writer = oneLine(h2Section(agents, 'Single writer'));
    expect(writer).toContain('`lanes.md`');
    expect(writer).toContain('`lane-reports/`');
    expect(writer).toContain(
      "a remote or read-only lane's final message is its report",
    );
    expect(oneLine(h2Section(agents, 'Orchestrator branch'))).toContain(
      '`oat project lane set`) refuse to run off the recorded branch',
    );
    const files = oneLine(h2Section(agents, 'Project files'));
    expect(files).toContain('`lanes.md`');
    expect(files).toContain('`lane-reports/`');
  });
});

/**
 * Runs the skill's first-use block (`for NAME in decisions memories ...`) against a stub
 * `oat template resolve` that copies the repository template raw, as the real
 * resolver does.
 */
function runFirstUse(
  root: string,
  block: string,
  env: Record<string, string>,
  resolveExit = 0,
): { status: number | null; stdout: string; stderr: string } {
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, 'oat'),
    [
      '#!/bin/bash',
      `[ "$1 $2" = "template resolve" ] || exit 9`,
      `[ "$4" = "--output" ] || exit 8`,
      `[ "${resolveExit}" = 0 ] || exit ${resolveExit}`,
      `cp "${TEMPLATES_DIR}/$3.md" "$5"`,
      '',
    ].join('\n'),
  );
  chmodSync(join(bin, 'oat'), 0o755);
  const result = spawnSync('/bin/bash', ['-c', block], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}` },
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

describe('freestyle decisions and memories (p10)', () => {
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const decisions = read(join(TEMPLATES_DIR, 'decisions.md'));
  const memories = read(join(TEMPLATES_DIR, 'memories.md'));
  const section = oneLine(h2Section(agents, 'Decisions and memories'));
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
    roots.length = 0;
  });

  it('pins the decisions.md and memories.md sections, with no template frontmatter', () => {
    expect(h2Headings(decisions)).toEqual([...DECISIONS_HEADINGS]);
    expect(h2Headings(memories)).toEqual([...MEMORIES_HEADINGS]);
    // `oat template resolve --output` copies raw, so first use writes exactly
    // what the scaffold writes only when there is nothing to render.
    for (const content of [decisions, memories]) {
      expect(content).not.toMatch(/^---$/m);
      expect(content).not.toMatch(/\{[A-Za-z ]+\}|YYYY-MM-DD/);
    }
    expect(decisions.startsWith('# Decisions\n')).toBe(true);
    expect(memories.startsWith('# Memories\n')).toBe(true);
    const form = oneLine(decisions);
    expect(form).toContain('a `### drNN · <decision statement>` heading');
    expect(form).toContain('`Supersedes: drNN`');
    expect(form).toContain('`Superseded by drNN, <date>`');
  });

  it('names both files in the AGENTS.md project files, single-writer list and resume line', () => {
    const files = oneLine(h2Section(agents, 'Project files'));
    expect(files).toContain('- `decisions.md`:');
    expect(files).toContain('- `memories.md`:');
    const writer = oneLine(h2Section(agents, 'Single writer'));
    expect(writer).toContain(
      "the project records: `shape.md`, `decisions.md`, `memories.md`, the project's documents,",
    );
    const first = agents.replace(/^---\n[\s\S]*?\n---\n+/, '').split('\n')[0];
    expect(first).toBe(AGENTS_FIRST_LINE);
    const order = [
      '`shape.md`',
      '`## Live`',
      '`decisions.md`',
      '`memories.md`',
    ];
    const offsets = order.map((name) => first?.indexOf(name) ?? -1);
    expect(offsets.every((offset) => offset >= 0)).toBe(true);
    expect([...offsets].sort((x, y) => x - y)).toEqual(offsets);
  });

  it('states the authority rule, the supersession steps and first-use creation', () => {
    expect(section).toContain(
      '`shape.md` how this project works, `decisions.md` what it chose about the work and why, `memories.md` what a returning agent should keep in mind, and `project-log.md` what happened and when',
    );
    expect(section).toContain(
      'A change to how the project works is a reshape: it stays in `shape.md`, with its `decision` entry in the project log.',
    );
    expect(section).toContain(
      'A decision about the work lives only in `decisions.md`',
    );
    expect(section).toContain(
      'points to `decisions.md` instead of repeating it',
    );
    expect(section).toContain('What is still true goes in `memories.md`');
    expect(section).toContain('by hand, with no command');
    expect(section).toContain(
      'add the new entry under `## Live` with `Supersedes: drNN`, then move the replaced entry intact to `## Superseded` and add `Superseded by drNN, <date>` to it',
    );
    expect(section).toContain(
      'Create each missing one with `oat template resolve <decisions|memories> --output <project-path>/<name>.md`, and only when it is absent',
    );
    expect(section).toContain(
      'A linked project starts with its own empty files',
    );
    // The shape.md Project log paragraph defers to decisions.md.
    const log = oneLine(
      h2Section(read(join(TEMPLATES_DIR, 'shape.md')), 'Project log'),
    );
    expect(log).toContain(
      'Decisions about the work live only in `decisions.md`',
    );
    expect(log).toContain('a `decision` entry may cite one by its `drNN`');
    expect(log).toContain('what is still true goes in `memories.md`');
  });

  describe("creates a missing file in the skill's resume step (SKILL.md Step 2)", () => {
    function step2(): string {
      return between(skillFiles()['SKILL.md'], '### Step 2', '### Step 3');
    }

    function block(): string {
      const body = /```bash\n([\s\S]*?)```/.exec(
        between(
          step2(),
          '**Create a missing `decisions.md` or `memories.md`.**',
          'Then determine:',
        ),
      )?.[1];
      expect(body, 'the first-use step has a bash block').toBeDefined();
      return body as string;
    }

    function project(): { root: string; project: string } {
      const root = mkdtempSync(join(tmpdir(), 'oat-freestyle-resume-'));
      roots.push(root);
      const path = join(root, 'project');
      mkdirSync(path);
      return { root, project: path };
    }

    it('runs after the claim and the AGENTS.md refresh, then reads Live and memories', () => {
      const text = step2();
      const claim = text.indexOf('**Claim first.**');
      const refresh = text.indexOf('**Refresh an older `AGENTS.md`.**');
      const create = text.indexOf(
        '**Create a missing `decisions.md` or `memories.md`.**',
      );
      expect(claim).toBeGreaterThan(-1);
      expect(claim).toBeLessThan(refresh);
      expect(refresh).toBeLessThan(create);
      expect(create).toBeLessThan(text.indexOf('Then determine:'));
      expect(oneLine(text)).toContain(
        'Then read all of the `## Live` section of `decisions.md`, and `memories.md`',
      );
      expect(oneLine(text)).toContain(
        'An entry under `## Superseded` is history; never act on it.',
      );
    });

    it('creates each absent file from the template and leaves an existing one byte-identical', () => {
      const { root, project: path } = project();
      writeFileSync(join(path, 'decisions.md'), '# Decisions\n\n- kept\n');
      const result = runFirstUse(root, block(), { PROJECT_PATH: path });
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        `freestyle: created ${join(path, 'memories.md')}\n`,
      );
      expect(read(join(path, 'memories.md'))).toBe(memories);
      expect(read(join(path, 'decisions.md'))).toBe('# Decisions\n\n- kept\n');

      const again = runFirstUse(root, block(), { PROJECT_PATH: path }, 3);
      expect(again.status).toBe(0);
      expect(again.stdout).toBe('');
    });

    it('stops when the template does not resolve', () => {
      const { root, project: path } = project();
      const result = runFirstUse(root, block(), { PROJECT_PATH: path }, 3);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        'could not create decisions.md from the decisions template; stopping',
      );
      expect(existsSync(join(path, 'memories.md'))).toBe(false);
    });
  });

  it("keeps the parent's decisions and memories out of an adopted shape, and points a document's decisions at decisions.md", () => {
    const kickoff = skillFiles()['references/kickoff.md'];
    const before = oneLine(between(kickoff, '## Before Shaping', '## Topics'));
    expect(before).toContain(
      'Copy only `shape.md`: this project keeps its own empty `decisions.md` and `memories.md`.',
    );
    const adapting = oneLine(
      between(kickoff, '#### Adapting a Copied Template', '### 4. Execution'),
    );
    expect(adapting).toContain(
      'Point a decisions section at `decisions.md`: decisions about the work live only there.',
    );
    expect(adapting).toContain(
      'replace the body of its `## Decisions` section with a line such as',
    );
    expect(h2Headings(read(join(TEMPLATES_DIR, 'plan-brief.md')))).toContain(
      'Decisions',
    );
  });

  it('names the lane notes path as authorized scratch in the dispatch section, and promotion after filing', () => {
    const dispatch = oneLine(
      h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Dispatch'),
    );
    expect(dispatch).toContain(
      'its lane notes path and report path; the task; and the report shape',
    );
    expect(dispatch).toContain(
      'to an uncommitted notes file in its own checkout, `.oat/analysis/lane-notes/<lane>-<dispatch>.md`',
    );
    expect(dispatch).toContain(
      "builds its report's Decisions and Learnings from it",
    );
    expect(dispatch).toContain(
      "names that path as authorized scratch, outside a same-checkout lane's `paths:`",
    );
    expect(dispatch).toContain(
      '`oat init` ignores `.oat/analysis/lane-notes/`',
    );
    expect(dispatch).toContain('`git check-ignore`');
    expect(dispatch).toContain('the brief names paths outside the checkout');
    expect(dispatch).toContain(
      'A read-only delegate keeps no notes: its brief tells it to return its decisions and learnings in its final message.',
    );
    const reports = oneLine(
      h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Lane reports'),
    );
    expect(reports).toContain(
      '4. Promote what you accept from its Decisions and Learnings: a decision as a `decisions.md` entry, and a gotcha, user preference or still-true context as a `memories.md` bullet, each citing the dispatch ID',
    );
    expect(reports.indexOf('3. Append')).toBeLessThan(
      reports.indexOf('4. Promote'),
    );
  });

  it('builds Decisions and Learnings from the lane notes and leaves the standing rules to the lane brief', () => {
    const report = oneLine(read(join(TEMPLATES_DIR, 'lane-report.md')));
    expect(report).toContain(
      'Build the Decisions and Learnings sections below from your lane notes file.',
    );
    expect(report).toContain(
      'The standing lane rules (no project records, the notes file, a report at every turn end) are in the lane brief.',
    );
    // The lane brief carries them once; the report does not repeat them.
    expect(report).not.toContain('do not write project records');
    expect(report).not.toContain('never commit it');
    const brief = oneLine(read(join(TEMPLATES_DIR, 'lane-brief.md')));
    expect(brief).toContain('You write no project records');
    expect(brief).toContain(
      'A read-only lane keeps no notes file and writes its decisions and learnings straight into its report.',
    );
  });
});

/** The lane report's sections, from the brief's Lane reports decision. */
const LANE_REPORT_SECTIONS = [
  'Summary',
  'Delivered',
  'Verification',
  'Decisions',
  'Deviations',
  'Steering received',
  'Review findings',
  'Learnings',
  'Open items',
  'Proposed log entries',
] as const;

function h3Headings(content: string): string[] {
  return [...content.matchAll(/^### (.+?)\s*$/gm)].map(
    (match) => match[1] as string,
  );
}

describe('freestyle record upkeep commands (p11)', () => {
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const records = oneLine(h2Section(agents, 'Records commands'));

  it('names --commit on lane set and log append beside the push step, with each scope', () => {
    const commit = records.indexOf(
      '`--commit` on `oat project lane set` and `oat project log append`',
    );
    const push = records.indexOf('`oat project push` and `oat project pull`');
    expect(commit).toBeGreaterThan(0);
    expect(push).toBeGreaterThan(commit);
    const bullet = records.slice(commit, push);
    expect(bullet).toContain(
      'by exact path, leaving every other change uncommitted',
    );
    expect(bullet).toContain('In a synced or local project');
    expect(bullet).toContain('Neither pushes');
    expect(bullet).toContain(
      '`git push` (shared) or `oat project push` (synced)',
    );
    const laneSet = createProjectLaneCommand().commands.find(
      (command) => command.name() === 'set',
    ) as Command;
    for (const command of [laneSet, createProjectLogAppendCommand()]) {
      expect(command.options.map((option) => option.long)).toContain(
        '--commit',
      );
    }
  });

  it('says the log key is optional and is added to a body that lacks it', () => {
    expect(records).toContain(
      '`--idempotency-key` is optional here: without one the command derives a key from the entry, so running the same append again writes nothing; a key the body lacks is added to its end.',
    );
  });
});

describe('freestyle lane report shape (p07)', () => {
  const template = read(join(TEMPLATES_DIR, 'lane-report.md'));
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  it('pins the report sections in order, Summary split into this round and the lane so far', () => {
    expect(h2Headings(template)).toEqual([...LANE_REPORT_SECTIONS]);
    expect(h3Headings(template)).toEqual(['This round', 'Lane so far']);
    expect(oneLine(template)).toContain(
      '**Tested SHA:** {full SHA; it must equal the delivered head}',
    );
    expect(oneLine(template)).toContain(
      'as its final message, with nothing after it',
    );
    // Embedded whole in a brief, so it carries no template frontmatter.
    expect(template.startsWith('# Lane report: {lane}-{dispatch}\n')).toBe(
      true,
    );
  });

  it('builds a dispatch brief that carries the report shape from the bundle alone (isolated HOME, no repository tier)', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'oat-lane-report-'));
    const home = await mkdtemp(join(tmpdir(), 'oat-lane-report-home-'));
    tempDirs.push(cwd, home);
    const output = join(cwd, 'lane-report.md');

    const result = await runTemplateResolve({
      name: 'lane-report',
      cwd,
      home,
      output,
      resolveProjectRoot: async () => {
        throw new CliError('not a repository', 1);
      },
      resolveAssetsRoot,
    });
    expect(result).toMatchObject({
      found: true,
      tier: 'bundle',
      path: null,
      output,
    });
    const shape = read(output);
    expect(shape).toBe(template);

    // The brief embeds the resolved shape whole, after the dispatch facts.
    const brief = [
      'You are lane l01 of project demo, dispatch d02.',
      'Rules: .oat/projects/shared/demo/AGENTS.md',
      'Shape: .oat/projects/shared/demo/shape.md',
      'Return this report as your final message:',
      '',
      shape,
    ].join('\n');
    expect(h2Headings(brief)).toEqual([...LANE_REPORT_SECTIONS]);
    expect(h3Headings(brief)).toEqual(['This round', 'Lane so far']);
    expect(brief).toContain(shape);
  });

  it('lets a user-tier lane-report.md override the bundled shape', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'oat-lane-report-'));
    const home = await mkdtemp(join(tmpdir(), 'oat-lane-report-home-'));
    tempDirs.push(cwd, home);
    mkdirSync(join(home, '.oat', 'templates'), { recursive: true });
    writeFileSync(
      join(home, '.oat', 'templates', 'lane-report.md'),
      '# Our report\n',
    );
    const output = join(cwd, 'lane-report.md');
    const result = await runTemplateResolve({
      name: 'lane-report',
      cwd,
      home,
      output,
      resolveProjectRoot: async () => {
        throw new CliError('not a repository', 1);
      },
      resolveAssetsRoot,
    });
    expect(result).toMatchObject({ found: true, tier: 'user' });
    expect(read(output)).toBe('# Our report\n');
  });
});

/** The standing lane brief's sections (p12, Outcome 10). */
const LANE_BRIEF_SECTIONS = [
  'Your dispatch',
  'Project records',
  'Lane notes',
  'Paths and commits',
  'Report',
] as const;

describe('freestyle lane brief (p12)', () => {
  const template = read(join(TEMPLATES_DIR, 'lane-brief.md'));
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  it('pins the lane brief sections and the standing boundaries, with no template frontmatter', () => {
    expect(h2Headings(template)).toEqual([...LANE_BRIEF_SECTIONS]);
    // Embedded whole in a dispatch brief, so it carries no frontmatter.
    expect(template.startsWith('# Lane brief\n')).toBe(true);
    const text = oneLine(template);
    expect(text).toContain(
      "Your dispatch brief extends them with this dispatch's facts and task and does not repeat them.",
    );
    const records = oneLine(h2Section(template, 'Project records'));
    expect(records).toContain('You write no project records');
    for (const file of [
      '`lanes.md`',
      '`lane-reports/`',
      '`shape.md`',
      '`decisions.md`',
      '`memories.md`',
      '`linked-projects.md`',
    ]) {
      expect(records, file).toContain(file);
    }
    expect(records).toContain('Return your report by the route below');
    expect(oneLine(h2Section(template, 'Lane notes'))).toContain(
      'It is authorized scratch, outside any `paths:` you were given; never commit it.',
    );
    expect(oneLine(h2Section(template, 'Paths and commits'))).toContain(
      'commit with exact paths (`oat internal commit-paths`), never a broad `git add`',
    );
    expect(oneLine(h2Section(template, 'Report'))).toContain(
      'Its Tested SHA must equal the delivered head',
    );
  });

  it('keeps Lane brief in the guide that Dispatch links to', () => {
    const laneBrief = oneLine(
      h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Lane brief'),
    );
    expect(laneBrief).toContain(
      '`oat template resolve lane-brief --output <path>` and embed it whole in every dispatch brief, which extends it',
    );
    expect(laneBrief).toContain('never repeating its rules');
    expect(laneBrief).toContain(
      "report's Tested SHA equals the delivered head",
    );
    expect(
      oneLine(
        h2Section(read(join(TEMPLATES_DIR, 'lane-guide.md')), 'Dispatch'),
      ),
    ).toContain('extends the standing lane brief (see Lane brief)');
    expect(oneLine(h2Section(agents, 'Records commands'))).toContain(
      '`lane-brief` and `lane-report` for a dispatch brief',
    );
  });

  it('builds a dispatch brief from the bundled lane brief and report shape alone (isolated HOME, no repository tier)', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'oat-lane-brief-'));
    const home = await mkdtemp(join(tmpdir(), 'oat-lane-brief-home-'));
    tempDirs.push(cwd, home);

    const resolved: Record<string, string> = {};
    for (const name of ['lane-guide', 'lane-brief', 'lane-report']) {
      const output = join(cwd, `${name}.md`);
      const result = await runTemplateResolve({
        name,
        cwd,
        home,
        output,
        resolveProjectRoot: async () => {
          throw new CliError('not a repository', 1);
        },
        resolveAssetsRoot,
      });
      expect(result).toMatchObject({
        found: true,
        tier: 'bundle',
        path: null,
        output,
      });
      resolved[name] = read(output);
    }
    expect(resolved['lane-brief']).toBe(template);
    expect(resolved['lane-guide']).toBe(
      read(join(TEMPLATES_DIR, 'lane-guide.md')),
    );

    // The standing brief, then only the dispatch's own facts, then the shape.
    const brief = [
      resolved['lane-brief'],
      '## This dispatch',
      '',
      '- Lane l01, dispatch d02 of project demo.',
      '- Rules: .oat/projects/shared/demo/AGENTS.md; shape: .oat/projects/shared/demo/shape.md',
      '- Worktree: ../demo-l01 on branch lane/l01',
      '- Lane notes: .oat/analysis/lane-notes/l01-d02.md',
      '- Task: add the export command.',
      '',
      'Return this report as your final message:',
      '',
      resolved['lane-report'],
    ].join('\n');
    expect(h2Headings(brief)).toEqual([
      ...LANE_BRIEF_SECTIONS,
      'This dispatch',
      ...LANE_REPORT_SECTIONS,
    ]);
    expect(brief.match(/You write no project records/g)).toHaveLength(1);
  });
});

/** The two checkpoint questions, from Outcome 10. */
const CHECKPOINT_QUESTIONS = [
  'Does the shape still fit?',
  'Is the plan and its process proportionate to its value?',
] as const;

describe('freestyle adopted plans and checkpoint questions (p12)', () => {
  const {
    'SKILL.md': skill,
    'references/kickoff.md': kickoff,
    'references/reshape.md': reshape,
  } = skillFiles();
  const shape = read(join(TEMPLATES_DIR, 'shape.md'));
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));

  it('keeps an adopted plan as written and records each process item as kept, mapped or dropped', () => {
    const documents = between(kickoff, '### 3. Documents', '### 4. Execution');
    // The intake is the last subsection of the Documents topic.
    const start = documents.indexOf('#### Adopting an Existing Plan');
    expect(start, 'Documents has an Adopting an Existing Plan step').toBe(
      documents.lastIndexOf('\n#### ') + 1,
    );
    const intake = oneLine(documents.slice(start));
    expect(intake).toContain('keep its _what_ and decide its _how_');
    expect(intake).toContain(
      'Keep what the plan delivers as written: its changes, their order and its acceptance criteria.',
    );
    expect(intake).toContain(
      '(its bookkeeping, gates, branches, review cadence and PR size) in this section beside the plan, one line each, as **kept**, **mapped** to a freestyle record',
    );
    expect(intake).toContain('or **dropped**');
    expect(intake).toContain(
      'A required gate, a review or an owner approval that the owner or the repository requires, is kept or mapped to an equivalent check, never dropped. Only discretionary process is dropped.',
    );
  });

  it('asks both checkpoint questions with their tests in reshape.md', () => {
    const questions = oneLine(h2Section(reshape, 'Checkpoint Questions'));
    expect(questions).toContain(
      'At every reshape checkpoint, and when a plan written after shaping is accepted, ask two questions',
    );
    for (const question of CHECKPOINT_QUESTIONS) {
      expect(questions, question).toContain(question);
    }
    expect(questions).toContain(
      'process above about 3x the code time needs a stated reason. This is a prompt to explain, not a hard rule',
    );
    expect(questions).toContain(
      'what risk it covers, and whether that risk exists now',
    );
    expect(questions).toContain(
      '**the lightest process that keeps the real gates:**',
    );
    expect(questions).toContain(
      'A "no" goes to the owner as a recommendation, with the lighter alternative, even in an unattended run.',
    );
    expect(oneLine(h2Section(reshape, 'Procedure'))).toContain(
      'At a checkpoint, ask the Checkpoint Questions first.',
    );
  });

  it('carries both checkpoint questions and their tests in the shape.md template and the project AGENTS.md', () => {
    const checkpoints = oneLine(h2Section(shape, 'Reshape checkpoints'));
    const rules = oneLine(h2Section(agents, 'Shaping and reshaping'));
    for (const [name, text] of [
      ['shape.md', checkpoints],
      ['AGENTS.md', rules],
    ] as const) {
      expect(text, name).toContain(
        'when a plan written after shaping is accepted',
      );
      expect(text, name).toContain('process time against code time');
      expect(text, name).toContain('safeguard');
      expect(text, name).toContain(
        'the lightest process that keeps the real gates',
      );
      expect(text, name).toContain(
        'A "no" goes to the owner as a recommendation, even in an unattended run.',
      );
    }
    for (const question of CHECKPOINT_QUESTIONS) {
      expect(checkpoints, question).toContain(question);
    }
    expect(checkpoints).toContain('(above about 3x needs a stated reason)');
    expect(rules).toContain(
      'does the shape still fit, and is the plan and its process proportionate to its value',
    );
    expect(
      oneLine(between(kickoff, '### 8. Reshape checkpoints', '## Finishing')),
    ).toContain(
      'and when a plan written after shaping is accepted, the two checkpoint questions in `references/reshape.md` are asked',
    );
  });

  it('names --commit on lane set and log append where the skill hands record upkeep over', () => {
    expect(oneLine(skill)).toContain(
      '`--commit` on `oat project lane set` and `oat project log append` commits each update by exact path in the same command, and neither pushes',
    );
    expect(oneLine(reshape)).toContain(
      '`--commit` on the step 6 append commits the project log by exact path in the same command; it pushes nothing.',
    );
  });
});

describe('oat-brainstorm freestyle route', () => {
  const brainstorm = read(
    join(REPO_ROOT, '.agents', 'skills', 'oat-brainstorm', 'SKILL.md'),
  );
  const branch9j = brainstorm.slice(
    brainstorm.indexOf('#### 9j'),
    brainstorm.indexOf('#### 9k'),
  );

  it('routes a related freestyle brainstorm to the reference file, never fold-back', () => {
    const router = brainstorm.slice(
      brainstorm.indexOf('#### 9h'),
      brainstorm.indexOf('#### 9i'),
    );
    expect(router).toContain(
      'For a freestyle project (`ACTIVE_PROJECT_MODE == "freestyle"`) there is no fold-back: proceed to branch 9j instead.',
    );
  });

  it("decides persistence from shape.md's commit agreement before the persistence block", () => {
    const decision = branch9j.indexOf('**Freestyle projects.**');
    const persistence = branch9j.indexOf(
      'PROJECT_SCOPE=$(oat project scope "$ACTIVE_PROJECT" --format value)',
    );
    expect(decision).toBeGreaterThan(0);
    expect(persistence).toBeGreaterThan(decision);
    const rule = branch9j.slice(decision, persistence);
    expect(rule).toContain('`## Commits, PRs and merges`');
    expect(rule).toContain('`_Not yet shaped._`');
    expect(rule).toContain('`Deferred:`');
    expect(rule).toContain(
      'skip the persistence block below: commit and push nothing',
    );
  });

  it('publishes a synced reference only when the agreement publishes now (m01 I-1, R7-1)', () => {
    // Run the published 9j persistence block, with the receipt parser the
    // skill defines, against a real synced project and a scratch origin.
    const persistence = /```bash\n([\s\S]*?)```/.exec(
      branch9j.slice(branch9j.indexOf('**Freestyle projects.**')),
    )?.[1];
    expect(persistence, '9j persistence block').toContain(
      'oat project push "$ACTIVE_PROJECT"',
    );
    const parserStart = brainstorm.indexOf('parse_synced_push_receipt() {');
    const parser = brainstorm
      .slice(parserStart, brainstorm.indexOf('\n   }\n', parserStart) + 5)
      .replace(/^ {3}/gm, '');
    expect(parser).toContain('process.stdout.write(value.sha)');
    const script = `${parser}\n${(persistence as string).replaceAll('<project-name>', 'demo')}\nprintf 'sha=%s\\n' "$REFERENCE_COMMIT_SHA"\n`;

    const root = mkdtempSync(join(tmpdir(), 'oat-brainstorm-publish-'));
    try {
      const cli = join(REPO_ROOT, 'packages', 'cli', 'dist', 'index.js');
      const bin = join(root, 'bin');
      const repo = join(root, 'repo');
      const origin = join(root, 'origin.git');
      mkdirSync(bin);
      writeFileSync(join(bin, 'oat'), `#!/bin/bash\nexec node "${cli}" "$@"\n`);
      chmodSync(join(bin, 'oat'), 0o755);
      const env = {
        ...process.env,
        HOME: join(root, 'home'),
        PATH: `${bin}:${process.env.PATH}`,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
        OAT_PROJECTS_DEFAULT_SCOPE: '',
        OAT_PROJECTS_ROOT: '',
      };
      const sh = (command: string, cwd = repo) => {
        const result = spawnSync('/bin/bash', ['-c', command], {
          cwd,
          encoding: 'utf8',
          env,
        });
        expect(result.status, `${command}\n${result.stderr}`).toBe(0);
        return result.stdout.trim();
      };
      sh(`git init -q --bare "${origin}" && git init -q "${repo}"`, root);
      sh(
        `git remote add origin "${origin}" && git commit -q --allow-empty -m init`,
      );
      sh(
        'oat --json project new demo --mode freestyle --scope synced --no-dashboard >/dev/null',
      );
      sh(
        'oat --json project new quickie --mode quick --scope synced --no-dashboard >/dev/null',
      );
      const project = '.oat/projects/synced/demo';
      const quickProject = '.oat/projects/synced/quickie';
      const remoteRef = (slug = 'demo') =>
        sh(`git ls-remote origin refs/oat/projects/${slug}`).split(/\s/)[0];
      const parentHead = sh('git rev-parse HEAD');

      const persist = (
        file: string,
        publish?: string,
        target = { path: project, mode: 'freestyle' },
      ) => {
        mkdirSync(join(repo, target.path, 'brainstorming'), {
          recursive: true,
        });
        writeFileSync(
          join(repo, target.path, 'brainstorming', file),
          `# ${file}\n`,
        );
        const result = spawnSync('/bin/bash', ['-c', script], {
          cwd: repo,
          encoding: 'utf8',
          env: {
            ...env,
            ACTIVE_PROJECT: target.path,
            ACTIVE_PROJECT_MODE: target.mode,
            REFERENCE_PATH: `${target.path}/brainstorming/${file}`,
            COMMIT_IDENTITY: `test-${file}`,
            ...(publish === undefined ? {} : { REFERENCE_PUBLISH: publish }),
          },
        });
        expect(result.status, result.stderr).toBe(0);
        return /sha=([0-9a-f]{40})/.exec(result.stdout)?.[1];
      };

      // Commit-only: committed in the project checkout, origin unchanged.
      const published = remoteRef();
      const commitOnly = persist('2026-11-22-commit-only.md', 'no');
      expect(commitOnly).toBe(sh(`git -C ${project} rev-parse HEAD`));
      expect(sh(`git -C ${project} status --porcelain`)).toBe('');
      expect(remoteRef(), 'commit-only agreement: origin ref unchanged').toBe(
        published,
      );
      // A push agreement (REFERENCE_PUBLISH unset) advances the origin ref.
      const pushed = persist('2026-11-22-pushed.md');
      expect(pushed).not.toBe(commitOnly);
      expect(remoteRef(), 'push agreement: origin ref advanced').toBe(pushed);
      // A REFERENCE_PUBLISH=no left in the shell by a freestyle run never
      // stops another mode's push (m01 R7-1).
      const quickBefore = remoteRef('quickie');
      const quickPushed = persist('2026-11-22-quick.md', 'no', {
        path: quickProject,
        mode: 'quick',
      });
      expect(quickPushed).not.toBe(quickBefore);
      expect(
        remoteRef('quickie'),
        'synced quick with a stale REFERENCE_PUBLISH=no: origin ref advanced',
      ).toBe(quickPushed);
      expect(sh('git rev-parse HEAD'), 'no parent branch commit').toBe(
        parentHead,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);

  it('hands back to oat-project-freestyle at the topic shape.md records', () => {
    const handBack = branch9j.slice(
      branch9j.indexOf('**Freestyle hand-back.**'),
    );
    expect(handBack).toContain('Return to `oat-project-freestyle`');
    expect(handBack).toContain('`**Shaping resumes at:**`');
    // The kickoff reference writes the line the brainstorm reads back.
    expect(skillFiles()['references/kickoff.md']).toContain(
      '`**Shaping resumes at:** <next topic not yet shaped>',
    );
  });

  it('carries the freestyle exceptions into the destinations catalog', () => {
    const destinations = read(
      join(
        REPO_ROOT,
        '.agents',
        'skills',
        'oat-brainstorm',
        'references',
        'destinations.md',
      ),
    );
    const entry = (title: string) => {
      const start = destinations.indexOf(`### Destination: ${title}`);
      expect(start, title).toBeGreaterThan(0);
      const end = destinations.indexOf('\n### ', start + 1);
      return destinations.slice(start, end === -1 ? undefined : end);
    };
    expect(entry('Active project — fold-back to upstream artifact')).toContain(
      '**Freestyle projects:** not offered.',
    );
    const reference = entry('Active project — brainstorming reference file');
    const exception = reference.slice(
      reference.indexOf(
        'A freestyle project is the exception (SKILL.md branch 9j)',
      ),
    );
    expect(exception).toContain('`## Commits, PRs and merges`');
    expect(exception).toContain('commit and push nothing');
    expect(exception).toContain('`oat-project-freestyle`');
  });

  it('names only shape.md headings in its freestyle rules', () => {
    const shapeHeadings = new Set(
      h2Headings(read(join(TEMPLATES_DIR, 'shape.md'))),
    );
    for (const match of branch9j.matchAll(/`## ([^`]+)`/g)) {
      expect(shapeHeadings.has(match[1] as string), match[1]).toBe(true);
    }
  });
});

/** Every Markdown file under `dir`, recursively. */
function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.md'))
    .map((entry) => join(dir, entry));
}

describe('documented journal check commands', () => {
  it('give every documented `oat project journal check` invocation a valid --at', () => {
    // `journal check` rejects a missing `--at` before it reads the project,
    // so a documented command without one always fails, freestyle included.
    const files = [
      join(TEMPLATES_DIR, 'project-agents.md'),
      join(REPO_ROOT, 'README.md'),
      join(REPO_ROOT, 'AGENTS.md'),
      join(REPO_ROOT, 'packages', 'cli', 'README.md'),
      ...markdownFiles(join(REPO_ROOT, '.agents', 'skills')),
      ...markdownFiles(join(REPO_ROOT, 'apps', 'oat-docs', 'docs')),
    ];
    const invocations: string[] = [];
    const missing: string[] = [];
    for (const file of files) {
      for (const match of read(file).matchAll(
        /oat project journal check[ \t]+--[^`\n]*/g,
      )) {
        invocations.push(match[0]);
        if (
          !/--at[ \t]+(?:implement-preflight|review|completion|<)/.test(
            match[0],
          )
        ) {
          missing.push(`${file.slice(REPO_ROOT.length + 1)}: ${match[0]}`);
        }
      }
    }

    expect(
      invocations.some((line) => line.includes('--project <project-path>')),
      'finds the project AGENTS.md template command',
    ).toBe(true);
    expect(invocations.length).toBeGreaterThanOrEqual(10);
    expect(missing).toEqual([]);
  });
});

describe('lean freestyle lane guidance (p14, Outcome 12)', () => {
  const agents = read(join(TEMPLATES_DIR, 'project-agents.md'));
  const guide = read(join(TEMPLATES_DIR, 'lane-guide.md'));

  it('keeps resume reconciliation and guide triggers in AGENTS, with moved rules only in the guide', () => {
    expect(h2Headings(guide)).toEqual([
      'Dispatch',
      'Lane brief',
      'Lane reports',
      'Lane placement',
    ]);
    for (const heading of h2Headings(guide))
      expect(h2Headings(agents)).not.toContain(heading);
    const working = oneLine(h2Section(agents, 'Working with lanes'));
    expect(working).toContain('On resume, read `lanes.md` before acting');
    expect(working).toContain('before any redispatch');
    expect(working).toContain(
      "before dispatching or re-dispatching a lane, when a lane reports back and before integrating a lane's branch",
    );
    expect(working).toContain(
      '`oat template resolve lane-guide --output <path>`',
    );
    expect(oneLine(guide)).toContain(
      'the rebased equivalent of the last reported commit, not the new branch tip',
    );
    expect(oneLine(guide)).toContain(
      'When you cannot identify that commit, leave the warning in place',
    );
  });

  it('authorizes a local scratch report, keeps remote/read-only final reports, and files before removal', () => {
    const brief = oneLine(read(join(TEMPLATES_DIR, 'lane-brief.md')));
    expect(brief).toContain(
      'brief authorizes that report path as scratch outside any `paths:`',
    );
    expect(brief).toContain('`git check-ignore`');
    expect(brief).toContain(
      'paths outside the checkout authorized by your brief',
    );
    for (const text of [
      brief,
      oneLine(read(join(TEMPLATES_DIR, 'lane-report.md'))),
      oneLine(guide),
      oneLine(h2Section(agents, 'Single writer')),
    ]) {
      expect(text).toContain('absolute path in');
      expect(text).toMatch(/remote or read-only lane.*final message/);
    }
    expect(oneLine(guide)).toContain("before the lane's worktree is removed");
    expect(oneLine(h2Section(agents, 'Single writer'))).toContain(
      'stays the only writer of `lane-reports/`',
    );
  });

  it('offers step-through or recommended defaults after the goal, and asks about check availability', () => {
    const kickoff = read(join(SKILL_DIR, 'references', 'kickoff.md'));
    const goal = oneLine(
      between(kickoff, '### 1. Goal', '### 2. Brainstorm or discovery'),
    );
    expect(goal).toContain('Once the goal is written');
    expect(goal).toContain('step through the remaining shaping topics');
    expect(goal).toContain(
      'table of recommended defaults to accept whole or except for named topics',
    );
    expect(oneLine(h2Section(kickoff, 'Topics'))).toContain(
      'Ask which required checks need a person, device or session available, and when',
    );
    expect(oneLine(read(join(SKILL_DIR, 'SKILL.md')))).not.toContain(
      'one topic at a time',
    );
  });
});
