import yargs from 'yargs';
import type { CommandModule } from 'yargs';

/**
 * Runs a command from a command line, as `formspree` would: the words after
 * the command's own name, like `'form_1 --limit 5'` for `submissions list`,
 * or as an array when a value holds spaces: `['Contact form', '--json']`.
 * The command's builder parses them, so its defaults, option names and
 * `.conflicts` rules all apply. Parsing is as strict as src/cli.ts. A line
 * it refuses rejects with yargs' message.
 *
 * Without --json or --no-json the output is text. src/cli.ts would print
 * JSON when an AI agent runs it, and these tests may well run under one.
 */
export const runLine = async <T>(
  command: CommandModule<object, T>,
  line: string | readonly string[] = [],
): Promise<void> => {
  // yargs splits a string on spaces, but keeps the quotes around a
  // positional, where a shell would take them away.
  if (typeof line === 'string' && /["']/.test(line)) {
    throw new Error(`Give a line with quotes as an array: ${line}`);
  }
  const name = String(command.command).replace(/ .*/, '');
  const argv = typeof line === 'string' ? `${name} ${line}` : [name, ...line];

  await yargs()
    .parserConfiguration({ 'greedy-arrays': false })
    .command(command)
    .demandCommand()
    .strict()
    .help(false)
    .version(false)
    .exitProcess(false)
    .option('skip-version-check', { type: 'boolean' })
    .middleware((args) => {
      args.json = args.json === true;
    })
    .fail((message, error) => {
      // A bug in the handler: parseAsync rejects with it.
      if (!message && error) return;
      throw new Error(message);
    })
    .parseAsync(argv);
};

/**
 * Calls a command's handler with only the arguments a test gives, with no
 * builder to fill in the rest. Only for the tests that runLine can't serve
 * yet: the delete commands, which are changing, and the login offer.
 */
export const run = <A>(
  command: { handler: (args: A) => void | Promise<void> },
  args: Partial<A> = {},
): void | Promise<void> => command.handler(args as A);
