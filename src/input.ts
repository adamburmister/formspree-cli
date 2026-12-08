import fs from 'node:fs';
import type { Argv } from 'yargs';
import { Failed } from './outcome.ts';
import { isObject } from './util.ts';

/**
 * The options that give a command a JSON object: --from a file, or
 * --stdin. `from` is the help for --from: what the file holds.
 */
export const options = <T>(yargs: Argv<T>, from: string) =>
  yargs
    .option('from', {
      type: 'string',
      describe: from,
    })
    .option('stdin', {
      type: 'boolean',
      describe: 'Read that JSON from stdin instead of a file',
    })
    .conflicts('from', 'stdin');

/** Reads a JSON object from a file, or from stdin when there's no path. */
const readJson = (file?: string): Record<string, unknown> => {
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

/** What --from and --stdin parse to. */
export interface Source {
  from?: string | undefined;
  stdin?: boolean | undefined;
}

/**
 * Whether --from or --stdin gives a JSON object to read: --stdin, or
 * --from with a path. --no-stdin and an empty --from give none.
 */
export const given = (args: Source): boolean =>
  args.stdin === true || Boolean(args.from);

/**
 * The JSON object a command was given with --from or --stdin, else an
 * empty one.
 */
export const read = (args: Source): Record<string, unknown> =>
  given(args) ? readJson(args.stdin ? undefined : args.from) : {};
