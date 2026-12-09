import chalk from 'chalk';
import { Parser } from 'yargs/helpers';
import * as accounts from './accounts.ts';
import * as agent from './agent.ts';
import { body, EXIT, exit, exitFor, exitForStatus } from './failure.ts';
import type { Failure } from './failure.ts';
import {
  InvalidId,
  InvalidKey,
  LoginRequired,
  Refused,
  RequestFailed,
} from './formspree.ts';
import * as log from './log.ts';
import { Cancelled } from './prompt.ts';
import * as steps from './steps.ts';
import type { Problem } from './types.ts';
import { errorCode, isObject } from './util.ts';

/**
 * How a command ends. A command says what happened: it returns a result,
 * or it throws a failure. This module alone decides how that ending is
 * printed, as JSON or as text, on stdout or stderr, and with which exit
 * code. It also decides where a command's progress lines go, so that with
 * --json stdout holds the result and nothing else.
 */

/** What every command is given that decides how it ends. */
export interface Mode {
  json?: boolean | undefined;
  /** The --key flag. The steps that a refusal names need it too. */
  key?: string | undefined;
}

/**
 * Where a command prints what it says while it works: stdout for a
 * person, stderr with --json, which keeps stdout for the result.
 */
export const progress = (mode: Mode): log.Print =>
  mode.json ? console.error : console.log;

/**
 * How a command ends: what it did, or how it failed. Only the half for the
 * run's mode is called, so each half can do work that only its mode needs,
 * as `login` does.
 */
export interface Result {
  /** What --json prints. An API body is printed unchanged (docs/adr/0001). */
  json(): unknown;
  /** Prints it for a person. It can ask for more, as paging does. */
  text(): void | Promise<void>;
  /** The exit code, when it is not 0. */
  exit?: number | undefined;
}

/** Thrown to end a command with a failure that the CLI words itself. */
export class Failed extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(failure.message);
    this.name = 'Failed';
    this.failure = failure;
  }
}

/**
 * Thrown when a command fails part way. Its cause is reported as it would
 * be on its own. Then `note`, on stderr, says how far the command got, or
 * what to do about it.
 */
export class Unfinished extends Error {
  readonly note: string;

  constructor(cause: unknown, note: string) {
    super('Unfinished', { cause });
    this.name = 'Unfinished';
    this.note = note;
  }
}

/**
 * Whether to print JSON: as --json or --no-json says, else when an AI
 * agent reads the output. The CLI asks once, before yargs parses the
 * command line, so a command line that yargs refuses is printed the same
 * way as a command's own failure.
 */
export const json = (argv: readonly string[]): boolean => {
  // yargs' own tokenizer, without a second yargs to set up.
  const asked: boolean | undefined = Parser([...argv], {
    boolean: ['json'],
    configuration: { 'populate--': true },
  }).json;
  return asked ?? agent.prefersJson();
};

/** Prints a value as --json does, on stdout. */
const print = (value: unknown): void => {
  console.log(JSON.stringify(value, null, 2));
};

/** Writes an indented line to stderr. */
const detail = (line: string): void => {
  console.error(`  ${line}`);
};

/** A failure that the CLI words itself, as how the command ends. */
const failure = (said: Failure): Result => ({
  json: () => body(said),
  text: () => {
    log.error(said.message);
    const { details = [], next = [] } = said;
    if (!details.length && !next.length) return;
    console.error('');

    for (const line of details) detail(line);
    if (details.length) console.error('');

    steps.printOwn(next);
  },
  exit: exitFor(said.code),
});

/**
 * Prints a bug in a command as --json reports it. yargs hands the bug to
 * cli.ts, which can't wait for `run`, so this prints at once. The bug
 * still ends the run, with its stack on stderr.
 */
export const unexpected = (bug: Error): void => {
  print(body({ code: 'UNEXPECTED', message: bug.message }));
  exit(exitFor('UNEXPECTED'));
};

/**
 * Says why the API refused a request. v1 answers with an RFC 9457 problem;
 * a few older errors are still { ok: false, error }.
 */
const problem = (status: number, data: unknown, withKey: boolean): void => {
  const body: Problem = isObject(data) ? data : {};
  const legacy = isObject(body.error) ? body.error.message : body.error;
  const reason = body.detail || legacy || 'Request failed';
  const errors = Array.isArray(body.errors) ? body.errors : [];
  const choices = Array.isArray(body.accounts) ? body.accounts : [];

  log.error(`${reason} ${chalk.gray(`(${status})`)}`);
  if (!errors.length && !choices.length && !body.next_steps) return;
  console.error('');

  for (const error of errors) {
    const allowed = Array.isArray(error.allowed)
      ? chalk.gray(` (allowed: ${error.allowed.join(', ')})`)
      : '';
    const path = error.path ? `${log.variable(error.path)}: ` : '';
    detail(`${path}${error.message}${allowed}`);
  }
  if (errors.length) console.error('');

  if (choices.length) {
    for (const account of choices) {
      detail(`${accounts.name(account)} ${chalk.gray(`(${account.id})`)}`);
    }
    console.error('');
    detail(`Pick one with ${log.variable('--account <id>')}`);
    console.error('');
  }

  steps.print(body.next_steps, { withKey, stderr: true });
};

/** What the API refused with: its body as it came, when it is JSON. */
const refused = (
  { status, body: answer }: Refused,
  withKey: boolean,
): Result => ({
  json: () =>
    isObject(answer)
      ? answer
      : body({
          code: 'REQUEST_FAILED',
          message: `Request failed (${status})`,
          retryable: status >= 500,
          extra: { status },
        }),
  text: () => problem(status, answer, withKey),
  exit: exitForStatus(status),
});

/** What there is to do about having no login the API will take. */
export const notLoggedIn = (reason: string): Failure => ({
  code: 'NOT_LOGGED_IN',
  message: reason,
  next: [
    {
      step: 'start_login',
      detail: 'Log in. It gives a link to approve in a browser.',
      command: 'formspree login --json',
    },
    {
      step: 'or_use_key',
      detail: 'Or set FORMSPREE_API_KEY to an API key.',
    },
  ],
});

/**
 * Why the credential was refused. With --json, the API's own 401 is
 * printed as it came, when there is one.
 */
const credentialRefused = (error: LoginRequired | InvalidKey): Result => {
  const said = failure(
    error instanceof LoginRequired
      ? notLoggedIn(error.message)
      : {
          code: 'INVALID_KEY',
          message: error.message,
          next: [
            {
              step: 'check_key',
              detail:
                'Check the --key flag or the FORMSPREE_API_KEY env variable.',
            },
          ],
        },
  );
  const answer = error.response?.data;
  return isObject(answer) ? { ...said, json: () => answer } : said;
};

const requestFailed = ({ cause, endpoint }: RequestFailed): Failure => {
  const why =
    errorCode(cause) ?? (cause instanceof Error ? cause.message : 'error');
  return {
    code: 'REQUEST_FAILED',
    message: `Request failed unexpectedly (${why} from ${endpoint})`,
    // Nothing reached the API, or nothing came back: worth another try.
    retryable: true,
  };
};

/**
 * How a command that threw `error` ends. Undefined for an error it does
 * not know: a bug, which is for the caller to throw.
 */
const ending = (mode: Mode, error: unknown): Result | undefined => {
  if (error instanceof Failed) return failure(error.failure);
  if (error instanceof Refused) return refused(error, Boolean(mode.key));
  if (error instanceof LoginRequired || error instanceof InvalidKey) {
    return credentialRefused(error);
  }
  if (error instanceof RequestFailed) return failure(requestFailed(error));
  if (error instanceof InvalidId) {
    return failure({ code: 'INVALID_INPUT', message: error.message });
  }
  return undefined;
};

/** Prints how a command ended, as JSON or as text, and sets its exit code. */
const end = async (mode: Mode, result: Result): Promise<void> => {
  if (mode.json) {
    print(await result.json());
  } else {
    await result.text();
  }
  if (result.exit) exit(result.exit);
};

/**
 * Runs `work`, and if it throws, prints how it failed and sets the exit
 * code. An error it doesn't know is a bug, which it throws on, so the run
 * ends with its stack.
 */
export const attempt = async (
  mode: Mode,
  work: () => Promise<void>,
): Promise<void> => {
  try {
    await work();
  } catch (error) {
    const cause = error instanceof Unfinished ? error.cause : error;
    if (cause instanceof Cancelled) {
      // The prompt has already said so.
      exit(EXIT.interrupted);
    } else {
      const result = ending(mode, cause);
      if (!result) throw cause;
      await end(mode, result);
    }
    if (error instanceof Unfinished) detail(error.note);
  }
};

/**
 * Runs a command's handler and prints how it ended: the result it returns,
 * or the failure it throws.
 */
export const run =
  <A extends Mode>(handler: (args: A) => Promise<Result> | Result) =>
  (args: A): Promise<void> =>
    attempt(args, async () => end(args, await handler(args)));
