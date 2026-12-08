import chalk from 'chalk';
import type { Argv } from 'yargs';
import * as accounts from '../accounts.ts';
import type { Args, Command } from '../command.ts';
import { withExamples } from '../command.ts';
import * as credentials from '../credentials.ts';
import * as endpoints from '../endpoints.ts';
import * as layout from '../layout.ts';
import * as log from '../log.ts';
import * as runner from '../runner.ts';

const builder = (yargs: Argv) => runner.options(yargs);

const handler = runner.run(
  async (args: Args<typeof builder>, formspree) => {
    const listed = await formspree.listAccounts();

    const endpoint = endpoints.current();
    const credential = credentials.apiKey(args.key) ? 'api_key' : 'login';

    return {
      json: () => ({ endpoint, credential, ...listed }),
      text: () => {
        log.success(
          credential === 'api_key'
            ? `Using an API key for ${endpoint}`
            : `Logged in to ${endpoint}`,
        );
        layout.block(
          listed.accounts.map(
            (account) =>
              `${accounts.name(account)} ${chalk.gray(`(${account.kind}, ${account.id})`)}`,
          ),
        );
      },
    };
  },
  { offerLogin: false },
);

export const command: Command<typeof builder> = {
  command: 'whoami',
  describe: 'Shows the accounts you are logged in to',
  builder: withExamples(builder, [
    ['$0 whoami', 'Lists the accounts the login or key can use'],
    [
      '$0 whoami --json',
      'As JSON, with the server and the kind of credential in use',
    ],
  ]),
  handler,
};
