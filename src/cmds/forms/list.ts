import chalk from 'chalk';
import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as forms from '../../forms.ts';
import * as layout from '../../layout.ts';
import * as log from '../../log.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  runner.options(yargs).option('project', {
    type: 'string',
    describe: "Only this project's forms, by its id",
  });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const listed = await formspree.listForms({ project: args.project });

  return {
    json: () => listed,
    text: () => {
      if (!listed.forms.length) {
        log.meta('No forms yet');
        return;
      }

      layout.block(
        layout.columns(
          ['Name', 'ID', 'Form POST URL', 'Project'],
          listed.forms.map((form) => [
            forms.title(form),
            form.id,
            chalk.cyan(form.url),
            form.project_id ?? '-',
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
  ]),
  handler,
};
