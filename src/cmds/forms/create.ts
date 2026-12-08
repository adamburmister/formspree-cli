import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as creation from '../../creation.ts';
import * as forms from '../../forms.ts';
import { optional } from '../../formspree.ts';
import type { Created, Formspree } from '../../formspree.ts';
import * as prompt from '../../prompt.ts';
import * as runner from '../../runner.ts';
import * as steps from '../../steps.ts';
import type { CreateFormBody, FormResponse } from '../../types.ts';
import type { Result } from '../../outcome.ts';

const builder = (yargs: Argv) =>
  forms
    .bodyOptions(
      creation.interactiveOption(
        creation.idempotencyOption(runner.options(yargs)),
      ),
    )
    .positional('name', {
      type: 'string',
      describe: "The form's name",
    })
    .option('project', {
      type: 'string',
      describe: 'The project to create it in, by its id',
    })
    .option('project-name', {
      type: 'string',
      describe:
        'The project to create it in, by name. Made if missing. Without either, the form lands in "Default Project"',
    })
    .option('account', {
      type: 'string',
      describe:
        'The account to create it on, by its acct_ id. Needed only when you can use several',
    })
    .conflicts('project', ['project-name', 'account']);

type CreateArgs = Args<typeof builder>;

const send = (args: CreateArgs, formspree: Formspree) => {
  const data: CreateFormBody = forms.body(args);
  if (args.project !== undefined) data.project_id = args.project;
  if (args.projectName !== undefined) data.project = args.projectName;
  if (args.account !== undefined) data.account_id = args.account;
  return formspree.createForm(data, { idempotencyKey: args.idempotencyKey });
};

/**
 * The new form. A person sees its details in a note, the HTML for it bare,
 * so it copies clean, and what's left to do in a box. With `close` the
 * note is drawn as the last part of the questions, which `close` ends.
 */
const show = (
  args: CreateArgs,
  created: Created<FormResponse>,
  close?: () => void,
): Result =>
  creation.created(created, ({ form, next_steps }) => {
    forms.note(form, { guide: Boolean(close) });
    if (close) close();
    else console.log('');
    forms.embed(form);
    steps.print(next_steps, { withKey: Boolean(args.key) });
  });

const handler = runner.run(async (args: CreateArgs, formspree) => {
  // The options that say what the form is. With none of them, in a
  // terminal, the command asks instead. --project, --project-name and
  // --account only say where it goes: each answers its own question, and
  // the rest are still asked.
  const contents = [
    args.formKey,
    args.email,
    args.webhook,
    args.app,
    args.redirect,
    args.recaptcha,
    args.from,
    args.stdin,
  ];
  if (!creation.asks(args, contents)) {
    return show(args, await send(args, formspree));
  }

  const { accounts } = await formspree.listAccounts();

  // The projects are only for the project question. A login that can't
  // list them can still name one.
  const placed = args.project !== undefined || args.projectName !== undefined;
  const listed = placed ? null : await optional(formspree.listProjects());

  return prompt.session(async (p) => {
    p.intro('New form');
    const answers = await forms.ask(p, {
      name: args.name,
      project: args.project,
      projectName: args.projectName,
      account: args.account,
      accounts,
      projects: listed?.projects ?? [],
    });

    const created = await prompt.spinning(
      p,
      'Creating the form',
      'The form was not created',
      () => send({ ...args, ...answers }, formspree),
    );
    return show(args, created, () =>
      p.outro('Add it to your site with the HTML below.'),
    );
  });
});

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
