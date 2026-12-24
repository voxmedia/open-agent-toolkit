import { Command } from 'commander';

import { createWorktreeInitCommand } from './init';

export function createWorktreeCommand(): Command {
  return new Command('worktree')
    .description('Prepare Git worktrees')
    .addCommand(createWorktreeInitCommand());
}
