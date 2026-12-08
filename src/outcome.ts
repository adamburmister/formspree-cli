import chalk from 'chalk';
import yargs from 'yargs';
import * as agent from './agent.ts';
import * as api from './api.ts';
import {
  AlreadyReported,
  body,
  EXIT,
  exitFor,
  exitForStatus,
} from './failure.ts';
import type { Failure } from './failure.ts';
import { Refused, RequestFailed } from './formspree.ts';
import * as log from './log.ts';
import { Cancelled } from './prompt.ts';
import * as steps from './steps.ts';
import type { Problem } from './types.ts';
import { errorCode, isObject } from './util.ts';

/**
 * How a command ends. A command says what happened: it returns a result,
 * or it throws a failure. This module alone decides how that is printed,
 * JSON or text, on stdout or stderr, and with which exit code.
 */

/** What every command is given that decides how it ends. */
export interface Mode {
  json?: boolean | undefined;
  /** The --key flag. The steps that a refusal names need it too. */
  key?: string | undefined;
}

/** What a command did. */
export interface Result {
  /** What --json prints. An API body is printed unchanged (docs/adr/0001). */
  json(): unknown;
  /** Prints it for a person, on stdout. It can ask for more, as paging does. */
  text(): void | Promise<void>;
  /**
   * Whether what the command found is a failure, like a submission that is
   * not valid. It ends with exit code 1.
   */
  failed?: boolean | undefined;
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

/** Sets the code the process exits with. Nothing else sets it. */
export const exit = (code: number): void => {
  process.exitCode = code;
};

/**
 * Whether to print JSON: as --json or --no-json says, else when an AI
 * agent reads the output. The CLI asks once, before yargs parses the
 * command line, so a command line that yargs refuses is printed the same
 * way as a command's own failure.
 */
export const json = (argv: readonly string[]): boolean => {
  const asked = yargs([...argv])
    .help(false)
    .version(false)
    .exitProcess(false)
    .option('json', { type: 'boolean' })
    .parseSync().json;
  return asked ?? agent.prefersJson();
};

/** Writes an indented line to stderr. */
const detail = (line: string): void => {
  console.error(`  ${line}`);
};

/** Prints a failure that the CLI words itself, and sets its exit code. */
const failed = (mode: Mode, failure: Failure): void => {
  exit(exitFor(failure.code));

  if (mode.json) {
    console.log(JSON.stringify(body(failure), null, 2));
    return;
  }

  log.error(failure.message);
  const { details = [], next = [] } = failure;
  if (!details.length && !next.length) return;
  console.error('');

  for (const line of details) detail(line);
  if (details.length) console.error('');

  steps.printOwn(next);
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
  const accounts = Array.isArray(body.accounts) ? body.accounts : [];

  log.error(`${reason} ${chalk.gray(`(${status})`)}`);
  if (!errors.length && !accounts.length && !body.next_steps) return;
  console.error('');

  for (const error of errors) {
    const allowed = Array.isArray(error.allowed)
      ? chalk.gray(` (allowed: ${error.allowed.join(', ')})`)
      : '';
    const path = error.path ? `${log.variable(error.path)}: ` : '';
    detail(`${path}${error.message}${allowed}`);
  }
  if (errors.length) console.error('');

  if (accounts.length) {
    for (const account of accounts) {
      detail(
        `${account.name || 'Personal account'} ${chalk.gray(`(${account.id})`)}`,
      );
    }
    console.error('');
    detail(`Pick one with ${log.variable('--account <id>')}`);
    console.error('');
  }

  steps.print(body.next_steps, { withKey, stderr: true });
};

/** Prints what the API refused with, and sets the exit code for it. */
const refused = (mode: Mode, { status, body }: Refused): void => {
  if (!mode.json) {
    problem(status, body, Boolean(mode.key));
  } else if (isObject(body)) {
    console.log(JSON.stringify(body, null, 2));
  } else {
    failed(mode, {
      code: 'REQUEST_FAILED',
      message: `Request failed (${status})`,
      retryable: status >= 500,
      extra: { status },
    });
  }
  exit(exitForStatus(status));
};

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
 * Prints why the credential was refused. With --json, the API's own 401 is
 * printed as it came, when there is one.
 */
const credentialRefused = (
  mode: Mode,
  error: api.LoginRequired | api.InvalidKey,
): void => {
  const answer = error.response?.data;
  if (mode.json && isObject(answer)) {
    console.log(JSON.stringify(answer, null, 2));
    exit(EXIT.auth);
  } else if (error instanceof api.LoginRequired) {
    failed(mode, notLoggedIn(error.message));
  } else {
    failed(mode, {
      code: 'INVALID_KEY',
      message: error.message,
      next: [
        {
          step: 'check_key',
          detail: 'Check the --key flag or the FORMSPREE_API_KEY env variable.',
        },
      ],
    });
  }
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
 * Prints how a command failed, and sets its exit code. False for an error
 * it does not know: a bug, which is for the caller to throw.
 */
export const report = (mode: Mode, error: unknown): boolean => {
  if (error instanceof Cancelled) {
    // The prompt has already said so.
    exit(EXIT.interrupted);
  } else if (error instanceof AlreadyReported) {
    // So has whatever stopped the command.
    if (process.exitCode === undefined) exit(EXIT.failure);
  } else if (error instanceof Failed) {
    failed(mode, error.failure);
  } else if (error instanceof Unfinished) {
    if (!report(mode, error.cause)) return false;
    detail(error.note);
  } else if (error instanceof Refused) {
    refused(mode, error);
  } else if (
    error instanceof api.LoginRequired ||
    error instanceof api.InvalidKey
  ) {
    credentialRefused(mode, error);
  } else if (error instanceof RequestFailed) {
    failed(mode, requestFailed(error));
  } else {
    return false;
  }
  return true;
};

/**
 * Runs a command's handler and prints how it ended: the result it returns,
 * as JSON or as text, or the failure it throws. A handler that returns
 * nothing has said all it has to say.
 */
export const run =
  <A extends Mode>(
    handler: (args: A) => Promise<Result | void> | Result | void,
  ) =>
  async (args: A): Promise<void> => {
    try {
      const result = await handler(args);
      if (!result) return;
      if (args.json) {
        console.log(JSON.stringify(await result.json(), null, 2));
      } else {
        await result.text();
      }
      if (result.failed) exit(EXIT.failure);
    } catch (error) {
      if (!report(args, error)) throw error;
    }
  };
