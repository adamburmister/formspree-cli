import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as deletion from '../../deletion.ts';
import * as forms from '../../forms.ts';
import type { Formspree } from '../../formspree.ts';
import * as prompt from '../../prompt.ts';
import * as runner from '../../runner.ts';
import * as submissions from '../../submissions.ts';

const builder = (yargs: Argv) =>
  deletion.yesOption(
    runner
      .options(yargs)
      .positional('submission', {
        type: 'string',
        describe:
          "The submission's id, sub_…. Leave it out in a terminal to pick from a form's newest",
      })
      .option('form', {
        type: 'string',
        describe:
          "Pick from this form's submissions, by its id or hashid, without asking which form",
      }),
  );

type DeleteArgs = Args<typeof builder>;

/** Asks which form the submission came to. Undefined when there are none. */
const pickForm = async (formspree: Formspree): Promise<string | undefined> => {
  const listed = await formspree.listForms();
  if (!listed.forms.length) return undefined;

  const form = await prompt.session((p) =>
    forms.pick(p, 'Form the submission came to', listed.forms),
  );
  return form.id;
};

const handler = runner.run((args: DeleteArgs, formspree) =>
  deletion.run(args, args.submission, {
    noun: 'submission',
    find: {
      step: 'list_submissions',
      detail: "List a form's submissions to find the one to delete, by its id.",
      command: 'formspree submissions list <form> --json',
    },
    lost: 'The submission is deleted for good.',
    // The form first, unless --form names it, then its newest submissions.
    list: async () => {
      const form = args.form ?? (await pickForm(formspree));
      if (form === undefined) return 'No forms, so no submissions to delete';

      const listed = await formspree.listSubmissions({
        form,
        limit: submissions.PAGE_SIZE,
        content: true,
      });
      // A server from before the limit sends no max_history_days.
      const days = listed.max_history_days ?? null;
      if (!listed.submissions.length && days !== null) {
        return `No submissions to delete. ${submissions.historyNote(days)}`;
      }
      return listed.submissions;
    },
    pick: submissions.pick,
    target: (id) => ({ id, title: id }),
    question: ({ id }) => `Delete submission ${id}?`,
    delete: ({ id }) => formspree.deleteSubmission(id),
  }),
);

export const command: Command<typeof builder> = {
  command: 'delete [submission]',
  describe: 'Deletes a submission',
  builder: withExamples(builder, [
    [
      '$0 submissions delete',
      'Asks which form, then lists its newest submissions to pick from',
    ],
    [
      '$0 submissions delete --form form_2pn3z4prqzza1',
      "Lists that form's newest submissions to pick from",
    ],
    [
      '$0 submissions delete sub_2pbfeqrs7zzbx --yes',
      'Deletes the submission without asking',
    ],
  ]),
  handler,
};
