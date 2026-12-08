import type { Argv } from 'yargs';
import type { Created } from './formspree.ts';
import * as log from './log.ts';
import type { Result } from './outcome.ts';
import * as prompt from './prompt.ts';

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
 * Whether a create can ask for its values: someone is there to answer.
 * --json and --no-interactive turn it off, as does a script's stdin. Each
 * create decides for itself which of its options make the questions
 * unneeded.
 */
export const asks = (args: {
  interactive?: boolean | undefined;
  json?: boolean | undefined;
}): boolean => args.interactive !== false && !args.json && prompt.interactive();

/**
 * The line that says a create was a replay: an earlier request with the
 * same idempotency key made it.
 */
export const noteReplay = (): void =>
  log.meta(
    'An earlier request used this idempotency key. Nothing new was created.',
  );

/**
 * What a create answered, as a result: the API's body for --json, and
 * `text` for a person, after a line that says when it was a replay.
 */
export const created = <T>(
  { body, replayed }: Created<T>,
  text: (body: T) => void,
): Result => ({
  json: () => body,
  text: () => {
    if (replayed) noteReplay();
    text(body);
  },
});
