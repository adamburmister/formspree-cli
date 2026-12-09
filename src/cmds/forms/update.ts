import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as forms from '../../forms.ts';
import * as contents from '../../forms/contents.ts';
import * as layout from '../../layout.ts';
import * as log from '../../log.ts';
import { Failed } from '../../outcome.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  contents
    .options(runner.options(yargs))
    .positional('form', {
      type: 'string',
      demandOption: true,
      describe: "The form's id, form_…, or its hashid",
    })
    .option('name', {
      type: 'string',
      describe: "The form's new name",
    });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const data = contents.body(args);
  if (!Object.keys(data).length) {
    throw new Failed({
      code: 'INVALID_USAGE',
      message: 'Nothing to change. Pass at least one option; see --help',
    });
  }

  const updated = await formspree.updateForm(args.form, data);

  return {
    json: () => updated,
    text: () => {
      log.success(`Form updated: ${forms.title(updated.form)}`);
      console.log('');
      layout.rows(forms.details(updated.form));
    },
  };
});

export const command: Command<typeof builder> = {
  command: 'update <form>',
  describe: 'Changes a form. Fields and actions you leave out stay as they are',
  builder: withExamples(builder, [
    [
      '$0 forms update form_2pn3z4prqzza1 --webhook https://example.com/hook',
      'Adds or replaces the webhook, and leaves the rest',
    ],
    [
      '$0 forms update form_2pn3z4prqzza1 --from contact.json',
      "Changes what the file names, like a field's rules",
    ],
  ]),
  handler,
};
