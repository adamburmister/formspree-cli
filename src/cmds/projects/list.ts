import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as layout from '../../layout.ts';
import * as log from '../../log.ts';
import * as projects from '../../projects.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  runner.options(yargs).option('account', {
    type: 'string',
    describe: "Only this account's projects, by its acct_ id",
  });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const listed = await formspree.listProjects({ account: args.account });

  return {
    json: () => listed,
    text: () => {
      if (!listed.projects.length) {
        log.meta('No projects yet');
        return;
      }

      layout.block(listed.projects.map(projects.line));
    },
  };
});

export const command: Command<typeof builder> = {
  command: 'list',
  describe: 'Lists your projects',
  builder: withExamples(builder, [
    ['$0 projects list', 'Lists every project the login or key can see'],
    [
      '$0 projects list --account acct_7d3f9a2c8e1b4f6a0c55 --json',
      "One account's projects, as JSON",
    ],
  ]),
  handler,
};
