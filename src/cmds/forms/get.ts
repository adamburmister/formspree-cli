import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as forms from '../../forms.ts';
import * as layout from '../../layout.ts';
import * as prompt from '../../prompt.ts';
import * as runner from '../../runner.ts';
import * as submissions from '../../submissions.ts';

const builder = (yargs: Argv) =>
  runner
    .options(yargs)
    .positional('form', {
      type: 'string',
      demandOption: true,
      describe: "The form's id, form_…, or its hashid",
    })
    .option('submissions', {
      type: 'boolean',
      describe:
        "Show the form's newest submissions too. In a terminal it asks; --no-submissions doesn't",
    });

type GetArgs = Args<typeof builder>;

/** Whether to show the submissions: as the flag says, else as answered. */
const wantsSubmissions = async (args: GetArgs): Promise<boolean> => {
  if (args.submissions !== undefined) return args.submissions;
  if (!prompt.attended()) return false;
  return prompt.session((p) =>
    p.confirm({
      message: "Show this form's submissions?",
      initialValue: true,
    }),
  );
};

const handler = runner.run(async (args: GetArgs, formspree) => {
  const found = await formspree.getForm(args.form);
  const { form } = found;
  const page = submissions.list(formspree, {
    form: form.id,
    limit: submissions.PAGE_SIZE,
    content: true,
  });

  return {
    // One JSON document: the form, with its first page beside it.
    json: async () =>
      args.submissions ? { ...found, submissions: await page.json() } : found,
    text: async () => {
      layout.block([forms.title(form)]);
      layout.rows(forms.details(form));

      if (await wantsSubmissions(args)) await page.text();
    },
  };
});

export const command: Command<typeof builder> = {
  command: 'get <form>',
  describe: 'Shows a form with its fields and actions',
  builder: withExamples(builder, [
    [
      '$0 forms get form_2pn3z4prqzza1',
      'Shows the form, then asks whether to show its submissions',
    ],
    [
      '$0 forms get form_2pn3z4prqzza1 --submissions --json',
      'The form and its newest submissions, as JSON',
    ],
  ]),
  handler,
};
