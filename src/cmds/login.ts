import type { Argv } from 'yargs';
import { JSON_BY_DEFAULT } from '../agent.ts';
import type { Args, Command } from '../command.ts';
import { withExamples } from '../command.ts';
import type { Step } from '../failure.ts';
import * as log from '../log.ts';
import * as login from '../login.ts';
import * as messages from '../messages.ts';
import * as oauth from '../oauth.ts';
import * as outcome from '../outcome.ts';
import { Failed } from '../outcome.ts';
import type { Result } from '../outcome.ts';
import * as spin from '../spinner.ts';

const builder = (yargs: Argv) =>
  yargs
    .option('scope', {
      type: 'string',
      describe: 'Space-separated scopes to request',
      default: oauth.DEFAULT_SCOPE,
    })
    .option('browser', {
      type: 'boolean',
      default: true,
      describe:
        'Open the login link in your browser. Turn off with --no-browser to only print it',
    })
    .option('json', {
      type: 'boolean',
      describe: `Start a login for someone else to approve: print the link and the code as JSON, and return without waiting. Finish it with --complete. ${JSON_BY_DEFAULT}`,
    })
    .option('complete', {
      type: 'boolean',
      describe: 'Finish a login that --json started, once it has been approved',
    })
    .option('wait', {
      type: 'number',
      default: 60,
      describe: 'How many seconds --complete waits for the approval',
    })
    // Declared only so `login --key` (or `-k`) is caught, not silently
    // ignored.
    .option('key', {
      alias: 'k',
      type: 'string',
      hidden: true,
    });

type LoginArgs = Args<typeof builder>;

/** What's left to do with a login that's waiting to be approved. */
const approval = (link: string, code: string): Step[] => [
  {
    step: 'ask_user_to_approve',
    detail: `Ask the user to open the link, check that it shows the code ${code}, and approve.`,
    url: link,
  },
  {
    step: 'complete_login',
    detail:
      'Once they have approved, run this to finish logging in. It waits up to a minute for the approval.',
    command: 'formspree login --complete',
  },
];

/**
 * Starts a login and hands it over: the link and the code for someone to
 * approve with, and what to run once they have.
 */
const handOver = async (
  endpoint: string,
  clientId: string,
  scope: string,
): Promise<unknown> => {
  try {
    const device = await login.start({ endpoint, clientId, scope });
    return {
      status: 'pending',
      endpoint,
      verification_uri: device.verification_uri,
      verification_uri_complete: device.verification_uri_complete,
      user_code: device.user_code,
      expires_in: device.expires_in ?? 900,
      next_steps: approval(device.verification_uri_complete, device.user_code),
    };
  } catch (error) {
    throw new Failed(login.describe(error, endpoint));
  }
};

/** Finishes a login that was handed over, once it has been approved. */
const finish = async (args: LoginArgs, endpoint: string): Promise<Result> => {
  // With --json there's nobody watching a spinner.
  const spinner = args.json
    ? undefined
    : spin.start('Waiting for you to approve in the browser');
  const completion = await login.complete({
    endpoint,
    wait: args.wait ?? 60,
  });
  spinner?.clear();

  switch (completion.status) {
    case 'logged_in':
      return {
        json: () => ({
          logged_in: true,
          endpoint,
          scope: completion.login?.scope,
        }),
        text: () => log.success('Logged in'),
      };

    case 'pending':
      throw new Failed({
        code: 'LOGIN_PENDING',
        message: 'The login has not been approved yet',
        // Nothing's wrong: the same command works once it's approved.
        retryable: true,
        next: approval(
          completion.waiting.verification_uri_complete,
          completion.waiting.user_code,
        ),
      });

    case 'none':
      throw new Failed({
        code: 'NO_PENDING_LOGIN',
        message: 'No login is waiting to be completed',
        next: [
          {
            step: 'start_login',
            detail:
              'Start a login first. It prints the link for the user to approve with.',
            command: 'formspree login --json',
          },
        ],
      });

    case 'failed':
      throw new Failed(login.describe(completion.error, endpoint));
  }
};

const handler = outcome.run(async (args: LoginArgs) => {
  const endpoint = oauth.endpoint();
  const clientId = oauth.clientIdFor(endpoint);

  if (args.key) {
    throw new Failed({
      code: 'INVALID_USAGE',
      message: "API keys don't need a login",
      next: [
        {
          step: 'use_key',
          detail:
            'Pass --key to the command itself, or set the FORMSPREE_API_KEY env variable.',
        },
      ],
    });
  }

  // No client id: a development endpoint without FORMSPREE_CLIENT_ID.
  if (!clientId) {
    throw new Failed({
      code: 'LOGIN_UNAVAILABLE',
      message: `Client ID is not set. Cannot log in to ${log.variable(endpoint)}`,
      next: [
        {
          step: 'use_key',
          detail: 'Set FORMSPREE_API_KEY to an API key instead.',
        },
      ],
    });
  }

  messages.usingEndpoint(endpoint, { stderr: args.json });

  if (args.complete) return finish(args, endpoint);

  const scope = args.scope || oauth.DEFAULT_SCOPE;
  // An agent has no browser of its own, so with --json the login is
  // handed over. A person approves it here, and the command waits.
  return {
    json: () => handOver(endpoint, clientId, scope),
    text: () =>
      login.logIn({ endpoint, clientId, scope, openBrowser: args.browser }),
  };
});

export const command: Command<typeof builder> = {
  command: 'login',
  describe: 'Logs in to Formspree in your browser',
  builder: withExamples(builder, [
    ['$0 login', 'Opens the browser and waits for you to approve'],
    [
      '$0 login --json',
      'For an agent: prints the link for someone to approve, and returns',
    ],
    ['$0 login --complete', 'Finishes that login once it has been approved'],
  ]),
  handler,
};
