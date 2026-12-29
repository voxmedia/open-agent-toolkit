import { createProgram } from '@app/create-program';
import type { Command } from 'commander';
import { describe, expect, it } from 'vitest';

import { registerCommands } from './index';

function createRegisteredProgram(): Command {
  const program = createProgram();
  registerCommands(program);
  return program;
}

function getCommandByPath(program: Command, path: string[]): Command {
  let current = program;
  for (const segment of path) {
    const next = current.commands.find((command) => command.name() === segment);
    if (!next) {
      throw new Error(`Command path not found: ${path.join(' ')}`);
    }
    current = next;
  }
  return current;
}

describe('help output snapshots', () => {
  it('pjm remote help lists convergence and recovery workflows', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['pjm', 'remote']).helpInformation();
    expect(help).toContain('closeout');
    expect(help).toContain('discussion');
    expect(help).toContain('resolve');
    expect(help).toContain('doctor');
    expect(help).toContain('migrate');
    expect(
      getCommandByPath(program, [
        'pjm',
        'remote',
        'closeout',
      ]).helpInformation(),
    ).toContain('--project <path>');
    expect(
      getCommandByPath(program, [
        'pjm',
        'remote',
        'discussion',
      ]).helpInformation(),
    ).toContain('--limit <count>');
  });
  it('leaf subcommand help shows Global Options with json/verbose/cwd', () => {
    const program = createRegisteredProgram();
    const syncHelp = getCommandByPath(program, ['sync']).helpInformation();
    expect(syncHelp).toContain('Global Options:');
    expect(syncHelp).toContain('--json');
    expect(syncHelp).toContain('--verbose');
    expect(syncHelp).toContain('--cwd <path>');
  });

  it('scope consumers show --scope as a local option', () => {
    const program = createRegisteredProgram();

    // sync is a scope consumer
    const syncHelp = getCommandByPath(program, ['sync']).helpInformation();
    expect(syncHelp).toContain('--scope <scope>');

    // providers set is a scope consumer
    const providersSetHelp = getCommandByPath(program, [
      'providers',
      'set',
    ]).helpInformation();
    expect(providersSetHelp).toContain('--scope <scope>');

    // providers codex materialize is a scope consumer
    const codexMaterializeHelp = getCommandByPath(program, [
      'providers',
      'codex',
      'materialize',
    ]).helpInformation();
    expect(codexMaterializeHelp).toContain('--scope <scope>');
  });

  it('scope non-consumers do not show --scope', () => {
    const program = createRegisteredProgram();

    // config set has no ancestor with --scope, so it should not appear at all
    const configSetHelp = getCommandByPath(program, [
      'config',
      'set',
    ]).helpInformation();
    expect(configSetHelp).not.toContain('--scope');

    // instructions sync has no ancestor with --scope; it hardcodes project scope
    const instructionsSyncHelp = getCommandByPath(program, [
      'instructions',
      'sync',
    ]).helpInformation();
    expect(instructionsSyncHelp).not.toContain('--scope');
  });

  it('init tools core does not have --scope as a local option', () => {
    // init tools core hardcodes user scope and should not advertise --scope
    // in its own Options section. Commander v12 includes ancestor commands'
    // options in the "Global Options:" section, so --scope (a local option on
    // the `init` ancestor) will appear there — but NOT in the local Options
    // section of `init tools core` itself, which is what we verify here.
    const program = createRegisteredProgram();
    const initToolsCoreHelp = getCommandByPath(program, [
      'init',
      'tools',
      'core',
    ]).helpInformation();
    // Local options section ends before "Global Options:" — split there and
    // verify --scope is not in the local section.
    const localSection = initToolsCoreHelp.split('Global Options:')[0] ?? '';
    expect(localSection).not.toContain('--scope');
  });

  it('init tools --help does not list --scope as a local option', () => {
    // `oat init tools` is intentionally NOT a scope consumer at the guided-runner
    // level (asymmetric with `oat tools install` which does advertise --scope).
    // Commander v12 includes ancestor commands' options in the "Global Options:"
    // section, so --scope (from `init`) will appear there — but it must NOT
    // appear in the local Options section of `init tools` itself. This test
    // locks the absence so a future accidental local --scope add is caught.
    const program = createRegisteredProgram();
    const initToolsHelp = getCommandByPath(program, [
      'init',
      'tools',
    ]).helpInformation();
    // Local options section ends before "Global Options:" — split there and
    // verify --scope is not in the local section.
    const localSection = initToolsHelp.split('Global Options:')[0] ?? '';
    expect(localSection).not.toContain('--scope');
  });

  it('root --help matches snapshot', () => {
    const help = createRegisteredProgram().helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat [options] [command]

      Open Agent Toolkit CLI for provider interoperability

      Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
        -h, --help        display help for command

      Commands:
        backlog           Manage file-backed backlog items and indexes
        decision          Manage file-backed decision records and indexes
        init [options]    Initialize canonical directories, manifest, and tool packs
        status [options]  Report provider sync and drift status
        sync [options]    Sync canonical content to provider views
        config            Read and write OAT config values
        gate              Resolve and manage workflow gate configuration
        local             Manage local-only paths (gitignored, worktree-synced)
        providers         Inspect provider capabilities and paths
        remove            Remove installed skills and managed provider views
        repo              Repository-level analysis and insight tools
        review            OAT review artifact commands
        doctor [options]  Run environment and setup diagnostics
        cleanup           Cleanup OAT project and artifact hygiene issues
        docs              OAT documentation bootstrap and maintenance commands
        instructions      Manage AGENTS.md and CLAUDE.md instruction file integrity
        index             OAT index generation commands
        pjm               Manage project-management repo reference docs
        project           Manage OAT project workflows
        state             OAT repo state commands
        template          Resolve OAT templates (repository, user, bundle)
        tools             Manage OAT tool packs (install, update, migrate, remove,
                          list)
        worktree          Prepare Git worktrees
        internal          Internal OAT maintenance commands
        help [command]    display help for command
      "
    `);
  });

  it('gate --help lists the review and route subcommands', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['gate']).helpInformation();

    expect(help).toMatch(
      /review \[options\] <prompt\.\.\.>\s+Run a review gate and map review findings to exit status/,
    );
    expect(help).toMatch(
      /route \[options\]\s+Choose a headless-safe reviewer execution route/,
    );
  });

  it('init --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['init']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat init [options] [command]

      Initialize canonical directories, manifest, and tool packs

      Options:
        --scope <scope>        Limit execution scope (choices: "project", "user",
                               "all", default: "all")
        --project-guidance     Create or append repository AGENTS.md tool guidance,
                               or print a manual patch
        --no-project-guidance  Decline repository AGENTS.md tool guidance
        --hook                 Install optional pre-commit hook
        --no-hook              Remove an installed optional pre-commit hook and skip
                               installing one
        --setup                Run guided setup after initialization
        -h, --help             display help for command

      Global Options:
        -V, --version          output the version number
        --json                 Output a single JSON document
        --verbose              Enable verbose debug output
        --cwd <path>           Override working directory

      Commands:
        tools [options]        Install OAT tool packs (core, ideas, docs, workflows,
                               utility, project-management, research, brainstorm)
      "
    `);
  });

  it('backlog generate-id --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'backlog',
      'generate-id',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat backlog generate-id [options] <title-or-slug>

      Generate a backlog item identifier (\`BL-YYMMDD-slug\`) from a title or slug

      Arguments:
        title-or-slug             Title or slug seed for the backlog item

      Options:
        --created-at <timestamp>  Creation timestamp seed for reproducible ID
                                  generation
        -h, --help                display help for command

      Global Options:
        -V, --version             output the version number
        --json                    Output a single JSON document
        --verbose                 Enable verbose debug output
        --cwd <path>              Override working directory
      "
    `);
  });

  it('backlog --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['backlog']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat backlog [options] [command]

      Manage file-backed backlog items and indexes

      Options:
        -h, --help                             display help for command

      Global Options:
        -V, --version                          output the version number
        --json                                 Output a single JSON document
        --verbose                              Enable verbose debug output
        --cwd <path>                           Override working directory

      Commands:
        init [options]                         Scaffold the canonical backlog directory structure and starter files
        new [options] <title>                  Create a new file-backed backlog item
        regenerate-index [options]             Regenerate the managed backlog index table
        archive [options] <id>                 Close out a backlog item: set a terminal status, record it in completed.md, move it to archived/, rewrite inbound .oat/repo references to it, and regenerate the index
        generate-id [options] <title-or-slug>  Generate a backlog item identifier (\`BL-YYMMDD-slug\`) from a title or slug
        help [command]                         display help for command
      "
    `);
  });

  it('template --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['template']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat template [options] [command]

      Resolve OAT templates (repository, user, bundle)

      Options:
        -h, --help                display help for command

      Global Options:
        -V, --version             output the version number
        --json                    Output a single JSON document
        --verbose                 Enable verbose debug output
        --cwd <path>              Override working directory

      Commands:
        resolve [options] <name>  Report which tier supplies a template and
                                  optionally copy it
        help [command]            display help for command
      "
    `);
  });

  it('template resolve --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'template',
      'resolve',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat template resolve [options] <name>

      Report which tier supplies a template and optionally copy it

      Arguments:
        name             Template name, such as plan or plan.md

      Options:
        --output <path>  Copy the resolved template to this file, replacing it
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('decision --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['decision']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat decision [options] [command]

      Manage file-backed decision records and indexes

      Options:
        -h, --help                  display help for command

      Global Options:
        -V, --version               output the version number
        --json                      Output a single JSON document
        --verbose                   Enable verbose debug output
        --cwd <path>                Override working directory

      Commands:
        init [options]              Scaffold the canonical decision directory and
                                    index
        regenerate-index [options]  Regenerate the managed decision index table
        new [options] <title>       Create a new file-backed decision record
        migrate [options]           Migrate legacy decision-record.md into decision
                                    records
        help [command]              display help for command
      "
    `);
  });

  it('decision new --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'decision',
      'new',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat decision new [options] <title>

      Create a new file-backed decision record

      Arguments:
        title                     Decision title

      Options:
        --decisions-root <path>   Decisions root directory (defaults to
                                  .oat/repo/reference/decisions)
        --status <status>         Decision status (default: "proposed")
        --context <text>          Initial context body text
        --decision <text>         Initial decision body text
        --consequences <text>     Initial consequences body text
        --created-at <timestamp>  Creation timestamp (the UTC calendar date
                                  determines the ID and record date)
        -h, --help                display help for command

      Global Options:
        -V, --version             output the version number
        --json                    Output a single JSON document
        --verbose                 Enable verbose debug output
        --cwd <path>              Override working directory
      "
    `);
  });

  it('backlog init --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'backlog',
      'init',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat backlog init [options]

      Scaffold the canonical backlog directory structure and starter files

      Options:
        --backlog-root <path>  Backlog root directory (defaults to
                               .oat/repo/pjm/backlog)
        -h, --help             display help for command

      Global Options:
        -V, --version          output the version number
        --json                 Output a single JSON document
        --verbose              Enable verbose debug output
        --cwd <path>           Override working directory
      "
    `);
  });

  it('backlog new --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'backlog',
      'new',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat backlog new [options] <title>

      Create a new file-backed backlog item

      Arguments:
        title                    Backlog item title

      Options:
        --priority <priority>    Item priority (default: "medium")
        --scope <scope>          Item scope (default: "task")
        --scope-estimate <size>  Optional scope estimate (XS|S|M|L|XL|XXL)
        --labels <labels>        Comma-delimited labels
        --description <text>     Initial description body text
        --backlog-root <path>    Backlog root directory (defaults to
                                 .oat/repo/pjm/backlog)
        -h, --help               display help for command

      Global Options:
        -V, --version            output the version number
        --json                   Output a single JSON document
        --verbose                Enable verbose debug output
        --cwd <path>             Override working directory
      "
    `);
  });

  it('status --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['status']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat status [options]

      Report provider sync and drift status

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        --hook           Emit a minimal pre-commit message: warn on managed drift,
                         info on strays
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('sync --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['sync']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat sync [options]

      Sync canonical content to provider views

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        --dry-run        Preview sync changes without applying
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('config --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['config']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat config [options] [command]

      Read and write OAT config values

      Options:
        -h, --help                   display help for command

      Global Options:
        -V, --version                output the version number
        --json                       Output a single JSON document
        --verbose                    Enable verbose debug output
        --cwd <path>                 Override working directory

      Commands:
        get <key>                    Get a resolved OAT config value
        set [options] <key> <value>  Set an OAT config value
        unset [options] <key>        Remove an OAT config value from one surface
        adopt [options] <template>   Adopt a bundled OAT config recommendation
        list                         List resolved OAT config values with sources
        dump                         Dump merged OAT config with source attribution
        describe [key]               Describe supported OAT config surfaces and keys
        help [command]               display help for command
      "
    `);
  });

  it('providers --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['providers']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat providers [options] [command]

      Inspect provider capabilities and paths

      Options:
        -h, --help                    display help for command

      Global Options:
        -V, --version                 output the version number
        --json                        Output a single JSON document
        --verbose                     Enable verbose debug output
        --cwd <path>                  Override working directory

      Commands:
        list [options]                List provider adapters and sync summary
        inspect [options] <provider>  Inspect provider details and mapping state
        set [options]                 Enable or disable providers in the selected
                                      scope's sync config (project by default)
        codex                         Codex provider utilities
        help [command]                display help for command
      "
    `);
  });

  it('providers list --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'providers',
      'list',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat providers list [options]

      List provider adapters and sync summary

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('providers inspect --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'providers',
      'inspect',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat providers inspect [options] <provider>

      Inspect provider details and mapping state

      Arguments:
        provider         Provider name

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('providers set --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'providers',
      'set',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat providers set [options]

      Enable or disable providers in the selected scope's sync config (project by
      default)

      Options:
        --scope <scope>         Sync config scope: project or user (choices:
                                "project", "user", default: "project")
        --enabled <providers>   Comma-separated providers to enable
        --disabled <providers>  Comma-separated providers to disable
        -h, --help              display help for command

      Global Options:
        -V, --version           output the version number
        --json                  Output a single JSON document
        --verbose               Enable verbose debug output
        --cwd <path>            Override working directory
      "
    `);
  });

  it('providers codex --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'providers',
      'codex',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat providers codex [options] [command]

      Codex provider utilities

      Options:
        -h, --help                          display help for command

      Global Options:
        -V, --version                       output the version number
        --json                              Output a single JSON document
        --verbose                           Enable verbose debug output
        --cwd <path>                        Override working directory

      Commands:
        materialize [options] <agent-name>  Materialize a canonical agent as a Codex
                                            role
        help [command]                      display help for command
      "
    `);
  });

  it('providers codex materialize --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'providers',
      'codex',
      'materialize',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat providers codex materialize [options] <agent-name>

      Materialize a canonical agent as a Codex role

      Arguments:
        agent-name           Canonical agent name

      Options:
        --scope <scope>      Materialization scope (choices: "project", "user",
                             default: "project")
        --model <model>      Codex model ID
        --effort <effort>    Codex reasoning effort
        --role-name <role>   Override generated Codex role name
        --agent-path <path>  Path to canonical agent markdown
        --dry-run            Preview files without writing
        -h, --help           display help for command

      Global Options:
        -V, --version        output the version number
        --json               Output a single JSON document
        --verbose            Enable verbose debug output
        --cwd <path>         Override working directory
      "
    `);
  });

  it('review --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['review']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat review [options] [command]

      OAT review artifact commands

      Options:
        -h, --help         display help for command

      Global Options:
        -V, --version      output the version number
        --json             Output a single JSON document
        --verbose          Enable verbose debug output
        --cwd <path>       Override working directory

      Commands:
        latest [options]   Find the most recent OAT review artifact
        check [options]    Report superseded and duplicate Reviews ledger rows
                           (advisory)
        resolve [options]  Bind a gate result event to its Reviews row and validate
                           it (fails closed)
        pending [options]  List required reviews still pending for a PR scope
                           (read-only)
        help [command]     display help for command
      "
    `);
  });

  it('review check --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'review',
      'check',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat review check [options]

      Report superseded and duplicate Reviews ledger rows (advisory)

      Options:
        --project <path>  Project path to check (defaults to the active project)
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });

  it('review resolve --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'review',
      'resolve',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat review resolve [options]

      Bind a gate result event to its Reviews row and validate it (fails closed)

      Options:
        --project <path>       Project path (defaults to the active project)
        --artifact <path>      The gate result's artifactPath
        --scope <scope>        The gate result's scope
        --type <type>          The gate result's reviewType (code or artifact)
        --run-id <id>          The gate result's runId
        --reviewed-head <sha>  The gate result's reviewedHead (full SHA)
        -h, --help             display help for command

      Global Options:
        -V, --version          output the version number
        --json                 Output a single JSON document
        --verbose              Enable verbose debug output
        --cwd <path>           Override working directory
      "
    `);
  });

  it('review pending --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'review',
      'pending',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat review pending [options]

      List required reviews still pending for a PR scope (read-only)

      Options:
        --project <path>  Project path (defaults to the active project)
        --scope <scope>   project, one milestone (mNN), or a comma list of phase ids
                          (pNN)
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });

  it('review latest --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'review',
      'latest',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat review latest [options]

      Find the most recent OAT review artifact

      Options:
        --project <path>      Project path to scan in addition to ad-hoc review
                              locations
        --actionable-project  Scan only active project reviews, excluding archived
                              and ad-hoc history
        -h, --help            display help for command

      Global Options:
        -V, --version         output the version number
        --json                Output a single JSON document
        --verbose             Enable verbose debug output
        --cwd <path>          Override working directory
      "
    `);
  });

  it('doctor --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['doctor']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat doctor [options]

      Run environment and setup diagnostics

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('remove --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['remove']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat remove [options] [command]

      Remove installed skills and managed provider views

      Options:
        -h, --help              display help for command

      Global Options:
        -V, --version           output the version number
        --json                  Output a single JSON document
        --verbose               Enable verbose debug output
        --cwd <path>            Override working directory

      Commands:
        skill [options] <name>  Remove a single installed skill by name
        skills [options]        Remove installed skills by pack
        help [command]          display help for command
      "
    `);
  });

  it('remove command exposes both skill and skills subcommands', () => {
    const program = createRegisteredProgram();
    const removeCommand = getCommandByPath(program, ['remove']);
    const commandNames = removeCommand.commands.map((command) =>
      command.name(),
    );
    expect(commandNames).toContain('skill');
    expect(commandNames).toContain('skills');
  });

  it('remove skill --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'remove',
      'skill',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat remove skill [options] <name>

      Remove a single installed skill by name

      Arguments:
        name             Skill name (e.g., oat-idea-scratchpad)

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        --dry-run        Preview removal without applying
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('remove skills --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'remove',
      'skills',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat remove skills [options]

      Remove installed skills by pack

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        --pack <pack>    Skill pack to remove
                         (core|ideas|docs|workflows|utility|project-management|research|brainstorm)
        --dry-run        Preview removal without applying
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('index --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['index']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat index [options] [command]

      OAT index generation commands

      Options:
        -h, --help      display help for command

      Global Options:
        -V, --version   output the version number
        --json          Output a single JSON document
        --verbose       Enable verbose debug output
        --cwd <path>    Override working directory

      Commands:
        init [options]  Generate a thin project-index.md for quick repo orientation
        help [command]  display help for command
      "
    `);
  });

  it('cleanup --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['cleanup']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat cleanup [options] [command]

      Cleanup OAT project and artifact hygiene issues

      Options:
        -h, --help           display help for command

      Global Options:
        -V, --version        output the version number
        --json               Output a single JSON document
        --verbose            Enable verbose debug output
        --cwd <path>         Override working directory

      Commands:
        project [options]    Cleanup project pointers, state, and lifecycle drift
        artifacts [options]  Cleanup stale review and external-plan artifacts
        help [command]       display help for command
      "
    `);
  });

  it('instructions --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['instructions']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat instructions [options] [command]

      Manage AGENTS.md and CLAUDE.md instruction file integrity

      Options:
        -h, --help          display help for command

      Global Options:
        -V, --version       output the version number
        --json              Output a single JSON document
        --verbose           Enable verbose debug output
        --cwd <path>        Override working directory

      Commands:
        validate [options]  Validate AGENTS.md/CLAUDE.md sync integrity for the
                            selected strategy
        sync [options]      Repair AGENTS.md/CLAUDE.md sync drift using the selected
                            strategy
        help [command]      display help for command
      "
    `);
  });

  it('docs --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['docs']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat docs [options] [command]

      OAT documentation bootstrap and maintenance commands

      Options:
        -h, --help                display help for command

      Global Options:
        -V, --version             output the version number
        --json                    Output a single JSON document
        --verbose                 Enable verbose debug output
        --cwd <path>              Override working directory

      Commands:
        check [options]           Read-only portable reader, navigation, command and
                                  diagram validation
        literals [options]        Read-only triad inline-code occurrence candidates;
                                  found does not prove runtime behavior
        analyze                   Show guidance for the oat-docs-analyze skill
        apply                     Show guidance for the oat-docs-apply skill
        generate-index [options]  Generate a docs index from markdown files
        init [options]            Bootstrap an OAT docs app or authored Markdown
                                  documentation
        migrate [options]         Migrate MkDocs markdown to Fumadocs format
                                  (admonitions, frontmatter)
        nav                       Docs navigation commands
        help [command]            display help for command
      "
    `);
  });

  it('docs analyze --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'docs',
      'analyze',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat docs analyze [options]

      Show guidance for the oat-docs-analyze skill

      Options:
        -h, --help     display help for command

      Global Options:
        -V, --version  output the version number
        --json         Output a single JSON document
        --verbose      Enable verbose debug output
        --cwd <path>   Override working directory
      "
    `);
  });

  it('docs apply --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['docs', 'apply']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat docs apply [options]

      Show guidance for the oat-docs-apply skill

      Options:
        -h, --help     display help for command

      Global Options:
        -V, --version  output the version number
        --json         Output a single JSON document
        --verbose      Enable verbose debug output
        --cwd <path>   Override working directory
      "
    `);
  });

  it('docs generate-index --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'docs',
      'generate-index',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat docs generate-index [options]

      Generate a docs index from markdown files

      Options:
        --check            Write nothing; exit 1 if the index is stale or missing
        --docs-dir <path>  Documentation source directory, resolved from the CWD
                           (default: literal \`<documentation.root>\` for Markdown;
                           otherwise \`<documentation.root>/docs\` when that directory
                           exists, or \`<documentation.root>\`)
        --output <path>    Output file path, resolved from the CWD (required outside
                           the content root for Markdown; otherwise default:
                           \`<documentation.root>/index.md\`)
        --exclude <glob>   Exclude matching paths, relative to the docs directory
                           (\`*\` within a segment, \`**\` across segments, trailing \`/\`
                           for directories only). Repeatable, and additive to
                           \`documentation.excludes\`
        -h, --help         display help for command

      Global Options:
        -V, --version      output the version number
        --json             Output a single JSON document
        --verbose          Enable verbose debug output
        --cwd <path>       Override working directory
      "
    `);
  });

  it('docs init --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['docs', 'init']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat docs init [options]

      Bootstrap an OAT docs app or authored Markdown documentation

      Options:
        --framework <framework>  Documentation framework (choices: "fumadocs",
                                 "mkdocs", "markdown")
        --app-name <name>        Docs app name (inapplicable to Markdown)
        --site-name <name>       Site display title or Markdown documentation title
        --target-dir <path>      Docs directory (Markdown defaults to docs; requires
                                 a dedicated directory)
        --ia-preset <preset>     Approved IA preset (requires --planned-pages; fresh
                                 empty target only)
        --planned-pages <count>  Anticipated reader pages: integer >=1; collapse
                                 below 15 (requires --ia-preset)
        --description <text>     Documentation description
        --lint <mode>            Markdown lint mode (choices: "none",
                                 "markdownlint-cli2")
        --format <mode>          Markdown format mode (choices: "oxfmt", "none")
        --no-root-patch          Skip root package.json patch (inapplicable to
                                 Markdown)
        --adopt                  Add missing baseline files to existing Markdown
                                 docs; preserve authored content (Markdown only)
        --dry-run                Preview Markdown files, config, and guidance without
                                 writes (Markdown only)
        --yes                    Accept defaults without prompting
        -h, --help               display help for command

      Global Options:
        -V, --version            output the version number
        --json                   Output a single JSON document
        --verbose                Enable verbose debug output
        --cwd <path>             Override working directory
      "
    `);
  });

  it('docs nav sync --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'docs',
      'nav',
      'sync',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat docs nav sync [options]

      Regenerate docs navigation from index.md contents: mkdocs.yml nav (MkDocs) or
      strict meta.json files (Fumadocs)

      Options:
        --target-dir <path>  Docs app directory containing mkdocs.yml or
                             source.config.ts (default: documentation.root, else the
                             current directory)
        --check              Write nothing; exit 1 if any navigation file is missing
                             or stale or any page is unlisted (hand-authored
                             navigation: membership and order only)
        -h, --help           display help for command

      Global Options:
        -V, --version        output the version number
        --json               Output a single JSON document
        --verbose            Enable verbose debug output
        --cwd <path>         Override working directory
      "
    `);
  });

  it('instructions validate --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'instructions',
      'validate',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat instructions validate [options]

      Validate AGENTS.md/CLAUDE.md sync integrity for the selected strategy

      Options:
        --strategy <strategy>  Sync strategy to check (overrides
                               instructions.claude.shims) (choices: "none",
                               "pointer", "symlink", "copy")
        -h, --help             display help for command

      Global Options:
        -V, --version          output the version number
        --json                 Output a single JSON document
        --verbose              Enable verbose debug output
        --cwd <path>           Override working directory
      "
    `);
  });

  it('instructions sync --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'instructions',
      'sync',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat instructions sync [options]

      Repair AGENTS.md/CLAUDE.md sync drift using the selected strategy

      Options:
        --dry-run              Preview sync changes without applying
        --force                Overwrite mismatched CLAUDE.md files
        --strategy <strategy>  Sync strategy for this run (overrides
                               instructions.claude.shims) (choices: "none",
                               "pointer", "symlink", "copy")
        -h, --help             display help for command

      Global Options:
        -V, --version          output the version number
        --json                 Output a single JSON document
        --verbose              Enable verbose debug output
        --cwd <path>           Override working directory
      "
    `);
  });

  it('index init --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['index', 'init']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat index init [options]

      Generate a thin project-index.md for quick repo orientation

      Options:
        --head-sha <sha>        Override HEAD SHA
        --merge-base-sha <sha>  Override merge-base SHA
        -h, --help              display help for command

      Global Options:
        -V, --version           output the version number
        --json                  Output a single JSON document
        --verbose               Enable verbose debug output
        --cwd <path>            Override working directory
      "
    `);
  });

  it('project --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['project']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project [options] [command]

      Manage OAT project workflows

      Options:
        -h, --help                                   display help for command

      Global Options:
        -V, --version                                output the version number
        --json                                       Output a single JSON document
        --verbose                                    Enable verbose debug output
        --cwd <path>                                 Override working directory

      Commands:
        archive [options] [project-path]             Manage archived project data
        check-state <project-path>                   Read-only strict YAML frontmatter mapping check for state.md (no lifecycle validation)
        closeout-check [options] <project-path>      Report whether a project closeout snapshot permits terminal completion (read-only)
        complete-discovery [options] <project-path>  Validate and mark a project discovery.md complete
        complete-state [options] <project-path>      Update a project state.md to the completed lifecycle shape
        delivery                                     Observe goal delivery registry members, check delivery evidence freshness, and record operator freshness waivers
        dispatch                                     Validate project dispatch provenance
        dispatch-ceiling                             Resolve OAT project dispatch ceiling metadata
        journal                                      Validate the implementation journal (read-only)
        lane                                         Manage a freestyle project's lane ledger (lanes.md)
        list [options]                               List tracked OAT projects
        linked                                       Manage a freestyle project's linked projects (not reviewer links; see \`oat project links\`)
        links [options] [project-path|slug]          Render pinned reviewer links for a synced OAT project
        log                                          Manage the append-only project observation log
        migrate [options] <project-path>             Migrate a shared OAT project to synced scope
        new [options] <name>                         Create or update an OAT project scaffold
        open [options] <name>                        Open or switch to an OAT project
        orchestrator                                 Manage a freestyle project's orchestrator branch
        pause [options] [name]                       Pause an OAT project
        promote [options] <project-path>             Promote an authored lite, brief or settled goal project to the quick workflow
        prune [options] [project-path|slug]          Permanently remove a synced project and its ref
        push [options] [project-path|slug]           Commit and publish a synced OAT project
        pull [options] [project-path|slug]           Materialize or update a synced OAT project
        scope [options] [project-path]               Report the scope of an OAT project
        set-mode <mode>                              [deprecated] No-op. Execution mode is no longer selectable.
        split                                        Evaluate, validate, and run oat-project-split payloads
        status [options]                             Show the current OAT project state
        validate-plan [options]                      Validate plan.md parallelism metadata against the plan phase list
        help [command]                               display help for command
      "
    `);
  });

  it('project dispatch record --help documents validate-only stdin input', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'dispatch',
      'record',
    ]).helpInformation();

    expect(help).not.toContain('--project');
    expect(help).toContain('writes nothing');
    expect(help).toContain('--event-file <json-file-or-dash>');
    expect(help).toMatch(/or -\s+for standard input/);
    expect(help).toContain('--format <format>');
    expect(help).toMatch(/line \(one\s+journal run line, run\/v1\)/);
    expect(help).toContain('--dispatch-stamp <line>');
    expect(help).not.toMatch(/launch/i);
  });

  it('project journal check --help documents the boundaries and read-only scope', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'journal',
      'check',
    ]).helpInformation();

    expect(help).toContain('writes nothing');
    expect(help).toContain('--project <path>');
    expect(help).toContain('--at <boundary>');
    expect(help).toMatch(/implement-preflight, review, or\s+completion/);
    expect(help).toContain('--scope <phases>');
  });

  it('dispatch-ceiling resolve help documents the ephemeral named ceiling tier', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'dispatch-ceiling',
      'resolve',
    ]).helpInformation();

    expect(help).toContain('--ceiling-tier <tier>');
    expect(help).toMatch(
      /choices: "economy", "balanced", "high",\s+"frontier"/,
    );
    expect(help).toMatch(/Invocation-only named maximum tier/);
    expect(help).toMatch(/never\s+persists configuration or project state/);
    expect(help).toContain('--report-scope <scope>');
    expect(help).toContain('--report-action <action>');
    expect(help).toContain('--task-class <class>');
    for (const taskClass of [
      'mechanical-recon',
      'intelligent-recon',
      'default-implementation',
      'hard-reasoning',
      'consequential',
    ]) {
      expect(help).toContain(taskClass);
    }
    expect(help).toContain('--task-effort <effort>');
    expect(help).toMatch(
      /Codex or Claude task effort classification\s+provenance/,
    );
    expect(help).toMatch(/choices: "implementation", "fix",\s+"review"/);
    expect(help).toMatch(/Dispatch Report V1 action/);
  });

  it('project status --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'status',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project status [options]

      Show the current OAT project state

      Options:
        --field <path>           Print a single field from the project status payload
                                 by dot path
        --project-path <path>    Read status from an explicit project path instead of
                                 the active project
        --shell <assignment...>  Print shell-safe NAME=value assignments for one or
                                 more NAME=path pairs
        -h, --help               display help for command

      Global Options:
        -V, --version            output the version number
        --json                   Output a single JSON document
        --verbose                Enable verbose debug output
        --cwd <path>             Override working directory
      "
    `);
  });

  it('project closeout-check --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'closeout-check',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project closeout-check [options] <project-path>

      Report whether a project closeout snapshot permits terminal completion
      (read-only)

      Arguments:
        project-path   Project path to check

      Options:
        --autonomous   Treat the closeout as autonomous (also implied by
                       OAT_AUTONOMOUS=1)
        -h, --help     display help for command

      Global Options:
        -V, --version  output the version number
        --json         Output a single JSON document
        --verbose      Enable verbose debug output
        --cwd <path>   Override working directory
      "
    `);
  });

  it('project delivery --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'delivery',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project delivery [options] [command]

      Observe goal delivery registry members, check delivery evidence freshness, and
      record operator freshness waivers

      Options:
        -h, --help         display help for command

      Global Options:
        -V, --version      output the version number
        --json             Output a single JSON document
        --verbose          Enable verbose debug output
        --cwd <path>       Override working directory

      Commands:
        refresh [options]  Observe registered goal delivery members with gh and
                           persist observations, endpoint attainment and derived
                           staleness in state.md
        check [options]    Report integrated-review and milestone exit-carrier
                           freshness for a goal milestone or delivery under the
                           bookkeeping-successor contract (read-only; status
                           undeliverable and exit 1 when not deliverable)
        waive [options]    Operator only: record a head-bound freshness waiver for a
                           registered goal delivery that is stale only through head
                           movement, restoring its passed review in state.md (refuses
                           under OAT_AUTONOMOUS=1)
        help [command]     display help for command
      "
    `);
  });

  it('project delivery refresh --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'delivery',
      'refresh',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project delivery refresh [options]

      Observe registered goal delivery members with gh and persist observations,
      endpoint attainment and derived staleness in state.md

      Options:
        --project <path>  Goal project path
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });

  it('project delivery check --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'delivery',
      'check',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project delivery check [options]

      Report integrated-review and milestone exit-carrier freshness for a goal
      milestone or delivery under the bookkeeping-successor contract (read-only;
      status undeliverable and exit 1 when not deliverable)

      Options:
        --recovery        Evaluate the committed phase-only recovery for the named
                          milestone
        --project <path>  Goal project path
        --subject <id>    Milestone (mNN) or registered delivery (dNN) to evaluate
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });

  it('project delivery waive --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'delivery',
      'waive',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project delivery waive [options]

      Operator only: record a head-bound freshness waiver for a registered goal
      delivery that is stale only through head movement, restoring its passed review
      in state.md (refuses under OAT_AUTONOMOUS=1)

      Options:
        --project <path>  Goal project path
        --delivery <id>   Registered delivery (dNN) to waive
        --reason <text>   Why the stale delivery is accepted
        --by <name>       Who waives it (default: git user.name)
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });

  it('project complete-state --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'complete-state',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project complete-state [options] <project-path>

      Update a project state.md to the completed lifecycle shape

      Arguments:
        project-path   Project path to update

      Options:
        --archived     Mark the completed project as archived locally
        --autonomous   Treat the closeout as autonomous (also implied by
                       OAT_AUTONOMOUS=1)
        -h, --help     display help for command

      Global Options:
        -V, --version  output the version number
        --json         Output a single JSON document
        --verbose      Enable verbose debug output
        --cwd <path>   Override working directory
      "
    `);
  });

  it('project new --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'new',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project new [options] <name>

      Create or update an OAT project scaffold

      Arguments:
        name                Project name (letters, numbers, dash, underscore)

      Options:
        --mode <mode>       Scaffold mode for new projects (default: quick); updates
                            reuse the existing mode when omitted (choices:
                            "spec-driven", "quick", "import", "lite", "brief",
                            "goal", "freestyle")
        --scope <scope>     Project scope (choices: "shared", "local", "synced")
        --force             Allow a duplicate slug in another scope; scaffold remains
                            non-destructive
        --no-set-active     Do not update active project in local config
        --no-dashboard      Do not refresh .oat/state.md after scaffold
        --no-commit         Do not commit the shared scaffold or synced pointer; does
                            not stop the synced publish
        --with-project-log  Create project-log.md regardless of workflow.projectLog
                            config
        --no-project-log    Do not create project-log.md during scaffolding
        --link-to <parent>  Freestyle only: create a linked child of this parent
                            (name or path); the child starts unclaimed and the parent
                            gets an open row in its linked-projects.md
        --purpose <text>    With --link-to: the one-line purpose recorded in the
                            parent row
        -h, --help          display help for command

      Global Options:
        -V, --version       output the version number
        --json              Output a single JSON document
        --verbose           Enable verbose debug output
        --cwd <path>        Override working directory
      "
    `);
  });

  it('project set-mode --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'project',
      'set-mode',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat project set-mode [options] <mode>

      [deprecated] No-op. Execution mode is no longer selectable.

      Arguments:
        mode           Ignored. Execution mode is no longer selectable.

      Options:
        -h, --help     display help for command

      Global Options:
        -V, --version  output the version number
        --json         Output a single JSON document
        --verbose      Enable verbose debug output
        --cwd <path>   Override working directory
      "
    `);
  });

  it('state refresh --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'state',
      'refresh',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat state refresh [options]

      Regenerate the OAT repo state dashboard (.oat/state.md)

      Options:
        -h, --help     display help for command

      Global Options:
        -V, --version  output the version number
        --json         Output a single JSON document
        --verbose      Enable verbose debug output
        --cwd <path>   Override working directory
      "
    `);
  });

  it('tools --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['tools']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools [options] [command]

      Manage OAT tool packs (install, update, migrate, remove, list)

      Options:
        -h, --help               display help for command

      Global Options:
        -V, --version            output the version number
        --json                   Output a single JSON document
        --verbose                Enable verbose debug output
        --cwd <path>             Override working directory

      Commands:
        list [options]           List installed tools with version and status
        outdated [options]       Show tools with available updates
        info [options] <name>    Show details for an installed tool
        has [options] <pack>     Check whether a bundled tool pack is available
        guidance                 Print the managed OAT tools AGENTS.md guidance block
                                 without installing or writing anything
        update [options] [name]  Update installed tools to bundled versions
        migrate [options]        Move an installed tool pack between scopes safely
        remove [options] [name]  Remove installed tools
        install [options]        Install OAT tool packs (core, ideas, docs,
                                 workflows, utility, project-management, research,
                                 brainstorm)
        help [command]           display help for command
      "
    `);
  });

  it('tools list --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['tools', 'list']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools list [options]

      List installed tools with version and status

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('tools outdated --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'tools',
      'outdated',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools outdated [options]

      Show tools with available updates

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('tools install --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'tools',
      'install',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools install [options] [command]

      Install OAT tool packs (core, ideas, docs, workflows, utility,
      project-management, research, brainstorm)

      Options:
        --project-guidance            Create or append repository AGENTS.md tool
                                      guidance, or print a manual patch
        --no-project-guidance         Decline repository AGENTS.md tool guidance
        --scope <scope>               Limit execution scope. With the default (all),
                                      each installed pack keeps its existing
                                      placement and a pack not yet installed lands at
                                      user scope; project or user writes only that
                                      scope. core is user-scope only (choices:
                                      "project", "user", "all", default: "all")
        --no-sync                     Skip auto-sync after install
        -h, --help                    display help for command

      Global Options:
        -V, --version                 output the version number
        --json                        Output a single JSON document
        --verbose                     Enable verbose debug output
        --cwd <path>                  Override working directory

      Commands:
        core [options]                Install OAT core skills (diagnostics, docs)
        ideas [options]               Install OAT ideas skills, templates, and idea
                                      workflow files
        docs [options]                Install OAT docs workflow skills
        project-management [options]  Install OAT project-management skills and
                                      templates
        workflows [options]           Install OAT workflows skills, agents,
                                      templates, and scripts
        utility [options]             Install OAT utility skills
        research [options]            Install OAT research skills
        brainstorm [options]          Install OAT brainstorm skill (always-on entry
                                      point with visual companion)
      "
    `);
  });

  it('tools remove --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'tools',
      'remove',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools remove [options] [name]

      Remove installed tools

      Arguments:
        name             Tool name to remove

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        --pack <pack>    Remove all tools in a pack
                         (core|ideas|docs|workflows|utility|project-management|research|brainstorm)
        --all            Remove all managed pack assets
        --dry-run        Preview removals without applying
        --no-sync        Skip auto-sync after removal
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('tools update --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'tools',
      'update',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools update [options] [name]

      Update installed tools to bundled versions

      Arguments:
        name             Tool name to update

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        --pack <pack>    Update all tools in a pack
                         (core|ideas|docs|workflows|utility|project-management|research|brainstorm)
        --all            Update all outdated tools
        --dry-run        Preview updates without applying
        --no-sync        Skip auto-sync after update
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('tools info --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['tools', 'info']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools info [options] <name>

      Show details for an installed tool

      Arguments:
        name             Tool name

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('tools has --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, ['tools', 'has']).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat tools has [options] <pack>

      Check whether a bundled tool pack is available

      Arguments:
        pack             Bundled tool pack name

      Options:
        --scope <scope>  Limit execution scope (choices: "project", "user", "all",
                         default: "all")
        -h, --help       display help for command

      Global Options:
        -V, --version    output the version number
        --json           Output a single JSON document
        --verbose        Enable verbose debug output
        --cwd <path>     Override working directory
      "
    `);
  });

  it('internal validate-oat-skills --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'internal',
      'validate-oat-skills',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat internal validate-oat-skills [options]

      Validate required structure of oat-* workflow skills

      Options:
        --base-ref <ref>  Also require changed canonical skills to bump version
                          relative to this git ref
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });

  it('internal validate-skill-version-bumps --help matches snapshot', () => {
    const program = createRegisteredProgram();
    const help = getCommandByPath(program, [
      'internal',
      'validate-skill-version-bumps',
    ]).helpInformation();
    expect(help).toMatchInlineSnapshot(`
      "Usage: oat internal validate-skill-version-bumps [options]

      Validate that changed canonical skills and agent roles bump version relative to
      a git base ref

      Options:
        --base-ref <ref>  Git ref used as the comparison base for changed canonical
                          skills and agent roles
        -h, --help        display help for command

      Global Options:
        -V, --version     output the version number
        --json            Output a single JSON document
        --verbose         Enable verbose debug output
        --cwd <path>      Override working directory
      "
    `);
  });
});
