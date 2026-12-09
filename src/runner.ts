import type { Argv } from 'yargs';
import * as agent from './agent.ts';
import * as endpoints from './endpoints.ts';
import type { Formspree } from './formspree.ts';
import { LoginRequired } from './formspree.ts';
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

type Operation = (...args: unknown[]) => Promise<unknown>;

/**
 * The port as a command sees it. Its first request names the endpoint,
 * unless it is formspree.io, and when it finds no login it makes the
 * login offer and is sent once more. Later requests go straight through.
 */
const firstRequest = (
  formspree: Formspree,
  offer: typeof login.offer | undefined,
): Formspree => {
  let first = true;

  const wrap =
    (operation: Operation): Operation =>
    async (...args) => {
      if (!first) return operation(...args);
      first = false;
      const endpoint = endpoints.current();
      // On stderr: a data command's stdout is its output.
      endpoints.notice(endpoint, console.error);
      try {
        return await operation(...args);
      } catch (error) {
        // Only the first request makes the offer. It is the one that finds
        // there is no login, and nothing is on the screen yet for the
        // question to break into, such as a spinner.
        const loggedIn =
          offer &&
          error instanceof LoginRequired &&
          (await offer(error, endpoint));
        if (!loggedIn) throw error;
        return operation(...args);
      }
    };

  // Every function on the port is an operation, apart from what every
  // object has, such as toString. A Proxy finds them on any adapter: the
  // interface has no names at run time, and a class adapter keeps its
  // methods on its prototype, out of Object.keys.
  return new Proxy(formspree, {
    get: (target, name, receiver) => {
      const value: unknown = Reflect.get(target, name, receiver);
      return typeof value === 'function' && !(name in Object.prototype)
        ? wrap((value as Operation).bind(target))
        : value;
    },
  });
};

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
      firstRequest(
        http.connect({ key: args.key }),
        offers && prompt.canAsk(args) ? login.offer : undefined,
      ),
    ),
  );
