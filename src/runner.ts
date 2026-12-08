import type { Argv } from 'yargs';
import * as agent from './agent.ts';
import type { Formspree } from './formspree.ts';
import * as http from './formspree/http.ts';
import * as login from './login.ts';
import * as outcome from './outcome.ts';
import type { Result } from './outcome.ts';
import * as prompt from './prompt.ts';

/** The options every command that uses the Formspree port takes. */
export const options = <T>(yargs: Argv<T>) =>
  yargs
    .option('key', {
      alias: 'k',
      type: 'string',
      describe:
        'API key to use instead of your login (or set FORMSPREE_API_KEY)',
    })
    .option('json', {
      type: 'boolean',
      describe: `Print the API response as JSON. ${agent.JSON_BY_DEFAULT}`,
    });

/**
 * Runs a command with the Formspree port to call the API through, and
 * prints how it ended.
 */
export const run = <A extends outcome.Mode>(
  handler: (args: A, formspree: Formspree) => Promise<Result>,
  { offerLogin: offers = true }: { offerLogin?: boolean } = {},
) =>
  outcome.run((args: A) =>
    handler(
      args,
      http.connect({
        key: args.key,
        offerLogin: offers && prompt.canAsk(args) ? login.offer : undefined,
      }),
    ),
  );
