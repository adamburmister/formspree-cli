import type { Argv } from 'yargs';
import * as accounts from '../../accounts.ts';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as creation from '../../creation.ts';
import * as projects from '../../projects.ts';
import * as runner from '../../runner.ts';
import * as steps from '../../steps.ts';
import type { CreateProjectBody } from '../../types.ts';

const builder = (yargs: Argv) =>
  creation
    .interactiveOption(creation.idempotencyOption(runner.options(yargs)))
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

const handler = runner.run((args: CreateArgs, formspree) =>
  creation.run(args, {
    noun: 'project',
    // A project is its name and its account. In a terminal the command
    // asks for whichever wasn't given: --account answers its own question
    // only.
    given: args.name !== undefined && args.account !== undefined,
    // A credential that can't create a project is asked nothing: the
    // server refuses whatever the answers are, and the refusal says why.
    known: async () => {
      const { accounts: listed, credential } = await formspree.listAccounts();
      const known = {
        name: args.name,
        account: args.account,
        accounts: listed,
      };
      return accounts.createsProjects(credential) &&
        projects.hasQuestions(known)
        ? known
        : null;
    },
    ask: projects.ask,
    send: (answered) => {
      const data: CreateProjectBody = {};
      if (answered.name !== undefined) data.name = answered.name;
      if (answered.account) data.account_id = answered.account;
      return formspree.createProject(data, {
        idempotencyKey: answered.idempotencyKey,
      });
    },
    shown: ({ project }) => ({
      line: projects.created(project),
      details: projects.details(project),
    }),
    after: ({ project, next_steps }) => {
      steps.print(next_steps, {
        project: project.id,
        withKey: Boolean(args.key),
      });
    },
    outro: 'Add a form to it next.',
  }),
);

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
