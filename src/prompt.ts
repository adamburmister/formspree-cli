import * as clack from '@clack/prompts';
import type {
  ConfirmOptions,
  MultiSelectOptions,
  SelectOptions,
  TextOptions,
} from '@clack/prompts';
import { guarded, type Spinner } from './spinner.ts';

/**
 * Thrown when a question is abandoned with Ctrl+C. By then the prompt has
 * said so on the terminal.
 */
export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'Cancelled';
  }
}

/**
 * @clack/prompts as its docs use it, with three things taken care of:
 *
 * - Everything is drawn on stderr, so stdout stays the command's output.
 * - `intro` opens a set of questions.
 * - A prompt that's cancelled says so with `cancel` and rejects with
 *   Cancelled, in place of an `isCancel` check after each one.
 */
export interface Prompts {
  intro(title: string): void;
  outro(message?: string): void;
  text(options: TextOptions): Promise<string>;
  confirm(options: ConfirmOptions): Promise<boolean>;
  select<Value>(options: SelectOptions<Value>): Promise<Value>;
  multiselect<Value>(options: MultiSelectOptions<Value>): Promise<Value[]>;
  /**
   * A spinner among the questions. Without `guide` it has no line of the
   * questions' own above it: for one that's cleared to make way for a
   * note, which brings that line itself.
   */
  spinner(options?: { guide?: boolean }): Spinner;
}

/** What a text prompt resolved with, or undefined when it was left empty. */
export const entered = (value: string | undefined): string | undefined =>
  value?.trim() || undefined;

/** Whether someone is at a terminal to answer questions. */
const interactive = (): boolean => Boolean(process.stdin.isTTY);

/**
 * Whether a command can ask its questions: someone is at a terminal to
 * answer them. --json is for a program to read, so it never asks, even in
 * a terminal. Creates, deletes and the login offer all ask by this rule.
 */
export const canAsk = (mode: { json?: boolean | undefined }): boolean =>
  !mode.json && interactive();

/**
 * Whether someone is at a terminal to answer a question and to read what
 * it brings. For a question that only offers more output: with stdout
 * piped to a file, nobody would see the question's point. It needs no
 * --json check, as `canAsk` does, because only a command's text output
 * asks it, and --json prints no text.
 */
export const attended = (): boolean =>
  interactive() && Boolean(process.stdout.isTTY);

const drawn = { output: process.stderr };

const answered = <T>(value: T | symbol): T => {
  if (clack.isCancel(value)) {
    clack.cancel('Cancelled. Nothing was changed.', drawn);
    throw new Cancelled();
  }
  // With the cancel symbol ruled out, what's left is the answer.
  return value as T;
};

const prompts: Prompts = {
  intro: (title) => clack.intro(title, drawn),
  outro: (message) => clack.outro(message, drawn),
  text: async (options) =>
    answered<string>(await clack.text({ ...options, ...drawn })),
  confirm: async (options) =>
    answered<boolean>(await clack.confirm({ ...options, ...drawn })),
  select: async <Value>(options: SelectOptions<Value>) =>
    answered<Value>(await clack.select({ ...options, ...drawn })),
  multiselect: async <Value>(options: MultiSelectOptions<Value>) =>
    answered<Value[]>(await clack.multiselect({ ...options, ...drawn })),
  spinner: ({ guide = true } = {}) =>
    guarded(clack.spinner({ ...drawn, withGuide: guide })),
};

/**
 * Runs `work` under a spinner among the questions. The spinner is cleared
 * when the work is done, for the note that comes next, and is left as
 * `failed` when it rejects.
 */
export const spinning = async <T>(
  p: Prompts,
  message: string,
  failed: string,
  work: () => Promise<T>,
): Promise<T> => {
  const spinner = p.spinner({ guide: false });
  spinner.start(message);
  try {
    const result = await work();
    spinner.clear();
    return result;
  } catch (error) {
    spinner.error(failed);
    throw error;
  }
};

/** Runs `run` with the prompts to ask its questions. */
export const session = <T>(run: (p: Prompts) => Promise<T>): Promise<T> =>
  run(prompts);
