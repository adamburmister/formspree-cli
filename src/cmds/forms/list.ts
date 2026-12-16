import chalk from 'chalk';
import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as forms from '../../forms.ts';
import * as layout from '../../layout.ts';
import * as log from '../../log.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  runner
    .options(yargs)
    .option('project', {
      type: 'string',
      describe: "Only this project's forms, by its id",
    })
    .option('account', {
      type: 'string',
      describe: "Only this account's forms, by its acct_ id",
    });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const listed = await formspree.listForms({
    project: args.project,
    account: args.account,
  });

  return {
    json: () => listed,
    text: () => {
      if (!listed.forms.length) {
        log.meta('No forms yet');
        return;
      }

      layout.block(
        layout.columns(
          ['Name', 'ID', 'Project', 'Form POST URL'],
          listed.forms.map((form) => [
            forms.title(form),
            form.id,
            form.project_id ?? '-',
            chalk.cyan(form.url),
          ]),
        ),
      );
    },
  };
});

export const command: Command<typeof builder> = {
  command: 'list',
  describe: 'Lists your forms',
  builder: withExamples(builder, [
    ['$0 forms list', 'Lists every form the login or key can see'],
    [
      '$0 forms list --project proj_2pn3r0jq7zz0t --json',
      "One project's forms, as JSON",
    ],
    [
      '$0 forms list --account acct_7d3f9a2c8e1b4f6a0c55',
      "One account's forms",
    ],
  ]),
  handler,
};
