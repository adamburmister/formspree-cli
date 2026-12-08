import type { Argv } from 'yargs';
import type { Created } from './formspree.ts';
import * as layout from './layout.ts';
import * as log from './log.ts';
import type { Result } from './outcome.ts';
import * as prompt from './prompt.ts';
import type { Prompts } from './prompt.ts';
import { capitalized } from './util.ts';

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

/** What a create is given that decides whether it can ask. */
interface Asking {
  interactive?: boolean | undefined;
  json?: boolean | undefined;
}

/**
 * Whether a create can ask for its values: someone is there to answer.
 * --no-interactive turns it off, as do --json and a script's stdin. Each
 * create decides for itself which of its options make the questions
 * unneeded.
 */
export const asks = (args: Asking): boolean =>
  args.interactive !== false && prompt.canAsk(args);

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

/**
 * What a create command gives the flow: its words, its questions and its
 * request. The flow owns the steps and their order.
 *
 * @typeParam A The command's arguments. The answers fill in what they
 *   left out.
 * @typeParam K What the questions need, looked up before they are asked.
 * @typeParam T What the API answers a create with.
 */
export interface Creatable<A, K, T> {
  /** What it is, in the singular: `form`. */
  noun: string;
  /** Whether the command line said enough that nothing is asked. */
  given: boolean;
  /**
   * What the questions need, looked up once they can be asked. Resolves
   * with null when there turns out to be nothing to ask.
   */
  known(): Promise<K | null>;
  /**
   * Asks for what the command line left out. Resolves with the answers,
   * under the options' names.
   */
  ask(p: Prompts, known: K): Promise<Partial<A>>;
  /** Creates it, from the command line and the answers. */
  send(args: A): Promise<Created<T>>;
  /**
   * The new one as the note that says it was made shows it: on one line,
   * and its details.
   */
  shown(body: T): { line: string; details: layout.Pairs };
  /** What a person sees under that note: how to use it, what's next. */
  after(body: T): void;
  /** What the questions end with, under the note. */
  outro: string;
}

/**
 * The new one, for a person: a note that says it was made, over its
 * details, then what comes after it. With `close` the note is drawn as
 * the last part of the questions, which `close` ends.
 */
const report = <A, K, T>(
  resource: Creatable<A, K, T>,
  made: Created<T>,
  close?: () => void,
): Result =>
  created(made, (body) => {
    const { line, details } = resource.shown(body);
    layout.note(`${capitalized(resource.noun)} created: ${line}`, details, {
      guide: Boolean(close),
    });
    if (close) close();
    else console.log('');
    resource.after(body);
  });

/**
 * Creates one from what the command line gave. When that is not enough,
 * and someone can answer, it asks for the rest first: questions that end
 * under the note that says it was made. Resolves with what was made.
 */
export const run = async <A extends Asking, K, T>(
  args: A,
  resource: Creatable<A, K, T>,
): Promise<Result> => {
  const { noun } = resource;
  if (resource.given || !asks(args)) {
    return report(resource, await resource.send(args));
  }

  const known = await resource.known();
  if (known === null) return report(resource, await resource.send(args));

  return prompt.session(async (p) => {
    p.intro(`New ${noun}`);
    const answers = await resource.ask(p, known);

    const made = await prompt.spinning(
      p,
      `Creating the ${noun}`,
      `The ${noun} was not created`,
      () => resource.send({ ...args, ...answers }),
    );
    return report(resource, made, () => p.outro(resource.outro));
  });
};
