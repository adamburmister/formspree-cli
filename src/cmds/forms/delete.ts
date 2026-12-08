import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as deletion from '../../deletion.ts';
import * as forms from '../../forms.ts';
import * as v1 from '../../v1.ts';

const builder = (yargs: Argv) =>
  v1
    .options(yargs)
    .positional('form', {
      type: 'string',
      describe:
        "The form's id, form_…, or its hashid. Leave it out in a terminal to pick from a list",
    })
    .option('yes', {
      alias: 'y',
      type: 'boolean',
      describe: 'Delete without asking first',
    });

type DeleteArgs = Args<typeof builder>;

const handler = v1.run((args: DeleteArgs, formspree) =>
  deletion.run(args, args.form, {
    noun: 'form',
    find: {
      step: 'list_forms',
      detail: 'List the forms to find the one to delete, by its id.',
      command: 'formspree forms list --json',
    },
    lost: 'The form and its submissions are deleted for good.',
    list: async () => (await formspree.listForms()).forms,
    pick: forms.pick,
    chosen: (form) => ({ id: form.id, title: forms.line(form) }),
    named: (id) => ({ id, title: id }),
    question: ({ title }) => `Delete form ${title} and its submissions?`,
    delete: ({ id }) => formspree.deleteForm(id),
  }),
);

export const command: Command<typeof builder> = {
  command: 'delete [form]',
  describe: 'Deletes a form and its submissions',
  builder: withExamples(builder, [
    ['$0 forms delete', 'Lists the forms to pick from, then asks'],
    [
      '$0 forms delete form_2pn3z4prqzza1 --yes',
      'Deletes the form and its submissions without asking',
    ],
  ]),
  handler,
};
