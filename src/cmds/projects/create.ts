import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import type { Created, Formspree } from '../../formspree.ts';
import * as log from '../../log.ts';
import * as projects from '../../projects.ts';
import * as prompt from '../../prompt.ts';
import type { CreateProjectBody, ProjectResponse } from '../../types.ts';
import * as v1 from '../../v1.ts';

const builder = (yargs: Argv) =>
  v1
    .interactiveOption(v1.idempotencyOption(v1.options(yargs)))
    .positional('name', {
      type: 'string',
      describe: "The project's name",
    })
    .option('account', {
      type: 'string',
      describe:
        'The account to create it on, by its acct_ id. Needed only when you can use several',
    });

type CreateArgs = Args<typeof builder>;

const send = (args: CreateArgs, formspree: Formspree) => {
  const data: CreateProjectBody = {};
  if (args.name !== undefined) data.name = args.name;
  if (args.account) data.account_id = args.account;
  return formspree.createProject(data, { idempotencyKey: args.idempotencyKey });
};

/**
 * Prints the new project: its details in a note, and what's left to do in
 * a box. With `close` the note is drawn as the last part of the
 * questions, which `close` ends.
 */
const show = (
  args: CreateArgs,
  created: Created<ProjectResponse>,
  close?: () => void,
): void =>
  v1.printCreated(args, created, ({ project, next_steps }) => {
    projects.note(project, { guide: Boolean(close) });
    if (close) close();
    else console.log('');
    v1.nextSteps(next_steps, {
      rewrite: {
        create_form: `Add a form to it: ${log.variable(
          `formspree forms create --project ${project.id}`,
        )}`,
      },
    });
  });

const handler = v1.run(async (args: CreateArgs, formspree) => {
  // A project is its name and its account. In a terminal the command asks
  // for whichever wasn't given: --account answers its own question only.
  const missing = args.name === undefined || args.account === undefined;
  if (!missing || !v1.asks(args, [])) {
    show(args, await send(args, formspree));
    return;
  }

  const { accounts } = await formspree.listAccounts();

  const known = { name: args.name, account: args.account, accounts };
  if (!projects.hasQuestions(known)) {
    show(args, await send(args, formspree));
    return;
  }

  await prompt.session(async (p) => {
    p.intro('New project');
    const answers = await projects.ask(p, known);

    const created = await prompt.spinning(
      p,
      'Creating the project',
      'The project was not created',
      () => send({ ...args, ...answers }, formspree),
    );
    show(args, created, () => p.outro('Add a form to it next.'));
  });
});

export const command: Command<typeof builder> = {
  command: 'create [name]',
  describe: 'Creates a project',
  builder: withExamples(builder, [
    ['$0 projects create', 'Asks for the name, in a terminal'],
    ['$0 projects create "Marketing site"', 'Creates it without asking'],
    [
      '$0 projects create "Marketing site" --account acct_7d3f9a2c8e1b4f6a0c55 --json',
      'On one account, printing the new project as JSON',
    ],
  ]),
  handler,
};
