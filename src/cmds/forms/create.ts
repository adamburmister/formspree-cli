import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as creation from '../../creation.ts';
import * as forms from '../../forms.ts';
import * as contents from '../../forms/contents.ts';
import * as placement from '../../forms/placement.ts';
import * as snippet from '../../forms/snippet.ts';
import * as runner from '../../runner.ts';
import * as steps from '../../steps.ts';

const builder = (yargs: Argv) =>
  placement.options(
    contents
      .options(
        creation.interactiveOption(
          creation.idempotencyOption(runner.options(yargs)),
        ),
      )
      .positional('name', {
        type: 'string',
        describe: "The form's name",
      }),
  );

type CreateArgs = Args<typeof builder>;

const handler = runner.run((args: CreateArgs, formspree) =>
  creation.run(args, {
    noun: 'form',
    // Any of the form's contents on the command line say what to make, so
    // nothing is asked. --project, --project-name and --account only say
    // where it goes: each answers its own question, and the rest are
    // still asked.
    given: contents.given(args),
    known: () => placement.choices(args, formspree),
    ask: (p, choices) => forms.ask(p, { ...args, ...choices }),
    send: (answered) =>
      formspree.createForm(
        { ...contents.body(answered), ...placement.body(answered) },
        { idempotencyKey: answered.idempotencyKey },
      ),
    shown: ({ form }) => ({
      line: forms.title(form),
      details: forms.details(form, { created: true }),
    }),
    // The HTML has nothing drawn around it, so that it copies clean.
    after: ({ form, next_steps }) => {
      snippet.embed(form);
      steps.print(next_steps, { withKey: Boolean(args.key) });
    },
    outro: 'Add it to your site with the HTML below.',
  }),
);

export const command: Command<typeof builder> = {
  command: 'create [name]',
  describe: 'Creates a form on Formspree',
  builder: withExamples(builder, [
    ['$0 forms create', 'Asks for each value, in a terminal'],
    [
      '$0 forms create "Contact" --email you@example.com',
      'Creates it from the options, with no questions',
    ],
    [
      '$0 forms create "Contact" --project proj_2pn3r0jq7zz0t --app slack --json',
      'In one project, printing the new form as JSON',
    ],
    [
      '$0 forms create --from contact.json',
      'Creates it from a JSON file, which can hold field rules',
    ],
  ]),
  handler,
};
