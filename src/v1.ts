import fs from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import chalk from 'chalk';
import type { Argv } from 'yargs';
import * as agent from './agent.ts';
import { AlreadyReported } from './failure.ts';
import type { Created, Formspree } from './formspree.ts';
import * as http from './formspree/http.ts';
import * as log from './log.ts';
import { logIn } from './login.ts';
import * as oauth from './oauth.ts';
import * as outcome from './outcome.ts';
import { Failed } from './outcome.ts';
import type { Result } from './outcome.ts';
import * as prompt from './prompt.ts';
import { isObject } from './util.ts';

/** What every command that calls /api/v1 is given. */
export interface CommonArgs {
  key?: string | undefined;
  json?: boolean | undefined;
}

/** The options every command that calls /api/v1 takes. */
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

/** The option for the creates that honor an Idempotency-Key. */
export const idempotencyOption = <T>(yargs: Argv<T>) =>
  yargs.option('idempotency-key', {
    type: 'string',
    describe:
      'Makes a retry safe: the same key within 24 hours returns the first result instead of creating again',
  });

/** The option for the creates that ask for what they weren't given. */
export const interactiveOption = <T>(yargs: Argv<T>) =>
  yargs.option('interactive', {
    type: 'boolean',
    describe:
      'Ask for the values when no options are given. On in a terminal; turn off with --no-interactive',
  });

/**
 * Whether a create should ask for its values: none of the options that
 * say what the new thing is were passed, and someone is there to answer.
 * --json and --no-interactive turn it off, as does a script's stdin.
 * Options that only say where it goes (a project, an account) aren't in
 * `contents`: they answer their own question and leave the rest to be
 * asked.
 *
 * @param contents The values of the options that say what is created
 */
export const asks = (
  args: { interactive?: boolean | undefined; json?: boolean | undefined },
  contents: readonly unknown[],
): boolean =>
  args.interactive !== false &&
  !args.json &&
  prompt.interactive() &&
  contents.every((value) => value === undefined);

export const print = <T>(
  args: CommonArgs,
  data: T,
  render: (data: T) => void,
): void => {
  if (args.json) {
    console.log(JSON.stringify(data, null, 2));
  } else {
    render(data);
  }
};

/** Prints what a create answered, saying first when it was a replay. */
export const printCreated = <T>(
  args: CommonArgs,
  { body, replayed }: Created<T>,
  render: (data: T) => void,
): void =>
  print(args, body, (data) => {
    if (replayed) {
      log.meta(
        'An earlier request used this idempotency key. Nothing new was created.',
      );
    }
    render(data);
  });

/**
 * Asks to log in, in a terminal, when a request finds no login. Turned
 * down, or failed, it ends the command with exit code 4.
 */
export const offerLogin: http.LoginOffer = async (error, endpoint) => {
  const clientId = oauth.clientIdFor(endpoint);
  if (!prompt.interactive() || !clientId) return false;

  const agreed = await prompt.session((p) =>
    p.confirm({ message: `${error.message}. Log in now?`, initialValue: true }),
  );
  if (!agreed) throw new Failed(outcome.notLoggedIn(error.message));
  if (!(await logIn({ endpoint, clientId, stderr: true }))) {
    throw new AlreadyReported();
  }
  return true;
};

/**
 * Runs a command that calls /api/v1, with the Formspree port to call it
 * through, and prints how it ended.
 */
export const run = <A extends CommonArgs>(
  handler: (args: A, formspree: Formspree) => Promise<Result | void>,
  { offerLogin: offers = true }: { offerLogin?: boolean } = {},
) =>
  outcome.run((args: A) =>
    handler(
      args,
      http.connect({
        key: args.key,
        offerLogin: offers && !args.json ? offerLogin : undefined,
      }),
    ),
  );

/** Reads a JSON object from a file, or from stdin when there's no path. */
export const readJson = (file?: string): Record<string, unknown> => {
  const name = file || 'The input';
  let text: string;
  try {
    text = fs.readFileSync(file || 0, 'utf8');
  } catch {
    throw new Failed({
      code: 'INVALID_INPUT',
      message: `${name} could not be read`,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Failed({
      code: 'INVALID_INPUT',
      message: `${name} is not valid JSON`,
    });
  }
  if (!isObject(parsed)) {
    throw new Failed({
      code: 'INVALID_INPUT',
      message: `${name} must hold a JSON object`,
    });
  }
  return parsed;
};

/**
 * The JSON object a command was given with --from or --stdin, else an
 * empty one.
 */
export const input = (args: {
  from?: string | undefined;
  stdin?: boolean | undefined;
}): Record<string, unknown> => {
  if (args.stdin) return readJson();
  return args.from ? readJson(args.from) : {};
};

type Cell = string | readonly string[] | null | undefined | false;

/** Labels with their values, for `table` and `rows`. */
export type Pairs = ReadonlyArray<readonly [label: string, value: Cell]>;

/**
 * Lays label and value pairs out in two columns, a line each, skipping
 * empty values. A value can be an array of lines. The label column is as
 * wide as its widest label, and at least `minWidth`: tables printed one
 * after another line up when they share it.
 */
export const table = (pairs: Pairs, minWidth = 0): string[] => {
  const shown = pairs
    .map(([label, value]) => [label, value ? [value].flat() : []] as const)
    .filter(([, lines]) => lines.length);
  const width = Math.max(minWidth, ...shown.map(([label]) => label.length));

  return shown.flatMap(([label, lines]) =>
    lines.map((line, i) => {
      const head = (i === 0 ? label : '').padEnd(width);
      return `${chalk.gray(head)}  ${line}`;
    }),
  );
};

/**
 * Lays rows out under gray column headers, each column as wide as its
 * widest cell. A cell can be colored: widths count only what's shown.
 * The last column isn't padded, so no line ends in spaces.
 */
export const columns = (
  headers: readonly string[],
  cells: ReadonlyArray<readonly string[]>,
): string[] => {
  const shown = (cell: string): number => stripVTControlCharacters(cell).length;
  const widths = headers.map((header, i) =>
    Math.max(header.length, ...cells.map((row) => shown(row[i] ?? ''))),
  );
  const pad = (cell: string, i: number, last: boolean): string =>
    last ? cell : cell + ' '.repeat(widths[i]! - shown(cell));
  const line = (row: readonly string[]): string =>
    row.map((cell, i) => pad(cell, i, i === row.length - 1)).join('  ');

  return [chalk.gray(line(headers)), ...cells.map(line)];
};

/** Prints label and value pairs as a table, indented, then a blank line. */
export const rows = (pairs: Pairs, minWidth = 0): void => {
  const lines = table(pairs, minWidth);
  for (const line of lines) console.log(`  ${line}`);
  if (lines.length) console.log('');
};
