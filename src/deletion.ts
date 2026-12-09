import type { Argv } from 'yargs';
import type { Step } from './failure.ts';
import * as layout from './layout.ts';
import * as log from './log.ts';
import { Failed } from './outcome.ts';
import type { Mode, Result } from './outcome.ts';
import * as prompt from './prompt.ts';
import type { Prompts } from './prompt.ts';
import { capitalized } from './util.ts';

/** The option that skips the question, and that a script must pass. */
export const yesOption = <T>(yargs: Argv<T>) =>
  yargs.option('yes', {
    alias: 'y',
    type: 'boolean',
    describe: 'Delete without asking first',
  });

/** The thing to delete, and what to call it when asking and reporting. */
export interface Target {
  id: string;
  title: string;
}

/**
 * What a delete command gives the flow: its words, its picker and its
 * delete. The flow owns the steps and their order.
 *
 * @typeParam C What the picker lists, like a form.
 * @typeParam T The target, with whatever more its delete needs.
 */
export interface Deletable<C extends { id: string }, T extends Target> {
  /** What it is, in the singular: `form`. */
  noun: string;
  /** How to find the id, for when none is given and nobody can pick. */
  find: Step;
  /** What a delete loses for good, said when nobody can confirm it. */
  lost: string;
  /** What to pick from, or why there's nothing to pick. */
  list(): Promise<readonly C[] | string>;
  /** Asks which of `choices` is meant, with `message` as the question. */
  pick(p: Prompts, message: string, choices: readonly C[]): Promise<C>;
  /**
   * The target with `id`: one given on the command line, or that of
   * `picked`, which is there when it was picked from the list.
   */
  target(id: string, picked?: C): T | Promise<T>;
  /** What to ask before deleting. */
  question(target: T): string;
  /** Lines to show above the question, like what else goes with it. */
  above?(target: T): readonly string[];
  /**
   * Runs in place of the question when --yes skips it. Throws when --yes
   * alone does not agree to what the question would name.
   */
  withYes?(target: T): void;
  /** Deletes it. Resolves with more for the JSON report, if there is any. */
  delete(target: T): Promise<Record<string, unknown> | void>;
}

/**
 * How a delete ends with nothing deleted. Only a person at a terminal gets
 * here, because --json never asks, but the JSON would say the same.
 */
const nothing = (why: string): Result => ({
  json: () => ({ deleted: null }),
  text: () => log.meta(why),
});

/** Lists and asks which to delete. Resolves with why, if nothing can be. */
const choose = async <C extends { id: string }, T extends Target>(
  resource: Deletable<C, T>,
): Promise<T | string> => {
  const choices = await resource.list();
  if (typeof choices === 'string') return choices;
  if (!choices.length) return `No ${resource.noun}s to delete`;

  const choice = await prompt.session((p) =>
    resource.pick(p, `${capitalized(resource.noun)} to delete`, choices),
  );
  return resource.target(choice.id, choice);
};

const agreed = async <C extends { id: string }, T extends Target>(
  resource: Deletable<C, T>,
  target: T,
): Promise<boolean> => {
  const above = resource.above?.(target) ?? [];
  if (above.length) layout.block(above, console.error);
  return prompt.session((p) =>
    p.confirm({ message: resource.question(target), initialValue: false }),
  );
};

/**
 * Deletes the one with `id`, or with no id, one picked from a list. It asks
 * first unless --yes says not to. Where nobody can pick or answer, or with
 * --json, it refuses before any request. Resolves with what was deleted,
 * or with why nothing was.
 */
export const run = async <C extends { id: string }, T extends Target>(
  args: Mode & { yes?: boolean | undefined },
  id: string | undefined,
  resource: Deletable<C, T>,
): Promise<Result> => {
  const { noun } = resource;
  const asks = prompt.canAsk(args);

  if (id === undefined && !asks) {
    throw new Failed({
      code: 'MISSING_ARGUMENT',
      message: `Say which ${noun} to delete: formspree ${noun}s delete <${noun}>`,
      next: [resource.find],
    });
  }
  if (!args.yes && !asks) {
    throw new Failed({
      code: 'CONFIRMATION_REQUIRED',
      message: `Pass --yes to delete a ${noun} when nobody can confirm it`,
      next: [
        {
          step: 'confirm',
          detail: `Run the command again with --yes. ${resource.lost}`,
        },
      ],
    });
  }

  const target =
    id === undefined ? await choose(resource) : await resource.target(id);
  if (typeof target === 'string') return nothing(target);

  if (args.yes) {
    resource.withYes?.(target);
  } else if (!(await agreed(resource, target))) {
    return nothing('Nothing deleted');
  }

  const more = await resource.delete(target);

  return {
    json: () => ({ deleted: target.id, ...more }),
    text: () => log.success(`${capitalized(noun)} deleted: ${target.title}`),
  };
};
